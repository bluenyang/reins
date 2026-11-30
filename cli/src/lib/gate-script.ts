import { parse } from 'yaml';

/**
 * The project's gate script (design §6): one POSIX shell file that reads `gates.yaml` when it runs, runs
 * its required commands in order and keeps their output, so a hook tool needs one line and the audit can
 * tell whether a commit passed. reins writes it; nothing in it calls reins or the network (024 S-15).
 */
export const GATE_SCRIPT = '.agents/harness/run-gates.sh';

/** Where the script keeps its logs: one file per tree hash of what was checked. */
export const GATE_LOGS = '.loctx/reports/gates';

/** The one line a hook tool runs for a stage (`pre-commit`, `pre-push`). */
export const hookLine = (stage: string): string => `sh ${GATE_SCRIPT} ${stage}`;

/** The stages whose changed files the script works out; any other stage runs every gate (spec 025 D-1). */
export const HOOK_STAGES = ['pre-commit', 'pre-push'] as const;

/**
 * An area glob as a regular expression over a path from the root (spec 025 D-1), as the script reads it:
 * `*` is any run of characters but `/`, `**` any run including `/` (`**\/` also none), `?` one character
 * but `/`; everything else is itself, and the whole path must match.
 */
export function areaRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i++;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** One gate of a run: whether it runs at this stage for these files, and why (the script's log line). */
export interface GateDecision {
  name: string;
  cmd: string;
  run: boolean;
  reason: string;
}

type RawGate = {
  cmd?: string;
  optional?: boolean;
  areas?: string[] | string | null;
  on?: string[] | string | null;
} | null;
const list = (v: string[] | string | null | undefined): string[] =>
  v === null || v === undefined ? [] : Array.isArray(v) ? v.map(String) : [String(v)];

/**
 * What the gate script does with a `gates.yaml` text (spec 025 D-1, D-2), in TypeScript: the gates in
 * order (`order` when it is there, else the order of `gates`), each run or skipped with the script's
 * reason. `files` are the changed files of a hook stage, or null when they are not known: every area
 * counts then. Only `pre-commit` and `pre-push` look at `on` and `areas`; any other stage runs every
 * required gate. Throws on a gate that names an area `areas` does not define, where the script stops.
 */
/** Files whose change makes every gate run. */
export const GATE_FILES = ['.agents/harness/gates.yaml', '.agents/harness/run-gates.sh'];

export function gatePlan(
  text: string | undefined,
  stage = 'manual',
  files: string[] | null = null,
): GateDecision[] {
  if (text === undefined) return [];
  const g = parse(text) as {
    gates?: Record<string, RawGate>;
    order?: string[];
    areas?: Record<string, string[] | string | null> | null;
  } | null;
  const gates = g?.gates ?? {};
  const defined = g?.areas ?? {};
  const hook = (HOOK_STAGES as readonly string[]).includes(stage);
  // a change to the gates themselves is checked by every gate (the script does the same)
  const selfChange = files?.some((f) => GATE_FILES.includes(f)) ?? false;
  if (selfChange) files = null;
  const touched = new Set(
    Object.entries(defined)
      .filter(
        ([, globs]) =>
          files !== null && list(globs).some((x) => files.some((f) => areaRegExp(x).test(f))),
      )
      .map(([a]) => a),
  );
  const out: GateDecision[] = [];
  for (const name of g?.order ?? Object.keys(gates)) {
    const x = gates[name];
    if (!x?.cmd) continue;
    const areas = list(x.areas);
    for (const a of areas)
      if (!(a in defined))
        throw new Error(`the gate ${name} names the area ${a}, which areas: does not define`);
    const on = list(x.on);
    const d = (run: boolean, reason: string) => out.push({ name, cmd: x.cmd!, run, reason });
    if (x.optional) d(false, 'optional');
    else if (hook && on.length && !on.includes(stage)) d(false, `not on ${stage}`);
    else if (!areas.length) d(true, 'always');
    else if (!hook) d(true, `stage ${stage} runs every gate`);
    else if (files === null)
      d(true, selfChange ? 'the gates themselves changed' : 'the changed files are not known');
    else {
      const hit = areas.filter((a) => touched.has(a));
      if (hit.length) d(true, `changed in ${hit.join(', ')}`);
      else d(false, `no change in ${areas.join(', ')}`);
    }
  }
  return out;
}

/** The required (not optional) gate commands of a `gates.yaml` text, in its order: what a full run runs. */
export function requiredGates(text: string | undefined): string[] {
  if (text === undefined) return [];
  const g = parse(text) as {
    gates?: Record<string, RawGate>;
    order?: string[];
  } | null;
  const gates = g?.gates ?? {};
  return (g?.order ?? Object.keys(gates))
    .map((n) => gates[n])
    .filter((x): x is { cmd: string } => !!x?.cmd && !x.optional)
    .map((x) => x.cmd);
}

/**
 * Reads the shape of `gates.yaml` that reins writes (024 S-16, spec 025 D-2) with POSIX awk and prints the
 * run plan: for each gate in order (`order` when it is there, names not in `gates` skipped; else the order
 * of `gates`) a line `= run <name>: <reason>` and `> <cmd>`, or `= skip <name>: <reason>`. A gate skips
 * when it is optional, when a hook stage is not in its `on`, or when none of its `areas` holds a changed
 * file. `stage`, `known` (`yes` when the changed files are known) and `why` come in with `-v`, the changed
 * files one per line in the file `cfile`. On any other shape inside `gates:`, `areas:` or `order:` it
 * prints `line <n>: <reason>` and exits 3.
 */
export const GATE_AWK = String.raw`
function fail(why) { print "line " NR ": " why; bad = 1; exit 3 }
function rest(r) {
  sub(/^ +/, "", r)
  if (r != "" && substr(r, 1, 1) != "#") fail("text after a quoted value")
}
function value(v,   out, c, i, n) {
  sub(/^ +/, "", v)
  if (v == "") return ""
  c = substr(v, 1, 1)
  # a comment where the value would start: no value (YAML reads null)
  if (c == "#") return ""
  if (c == "|" || c == ">") fail("a multi-line value")
  if (c == "&" || c == "*") fail("an anchor or alias")
  if (c == "{" || c == "[") fail("flow style")
  if (c == "'") {
    out = ""; n = length(v)
    for (i = 2; i <= n; i++) {
      c = substr(v, i, 1)
      if (c == "'") {
        if (substr(v, i + 1, 1) == "'") { out = out "'"; i++; continue }
        rest(substr(v, i + 1)); return out
      }
      out = out c
    }
    fail("an unclosed quote")
  }
  if (c == "\"") {
    out = ""; n = length(v)
    for (i = 2; i <= n; i++) {
      c = substr(v, i, 1)
      if (c == "\\") {
        c = substr(v, i + 1, 1)
        if (c != "\"" && c != "\\") fail("an escape other than a quote or a backslash")
        out = out c; i++; continue
      }
      if (c == "\"") { rest(substr(v, i + 1)); return out }
      out = out c
    }
    fail("an unclosed quote")
  }
  if (match(v, / #/)) v = substr(v, 1, RSTART - 1)
  sub(/ +$/, "", v)
  return v
}
function word(v) { sub(/^ +/, "", v); sub(/ +#.*$/, "", v); sub(/ +$/, "", v); return v }
# one list item: "- <value>"
function item(l,   v) {
  # the items of one list stand at one indentation; a list at two is no YAML
  match(l, /^ */)
  if (lind == "") lind = RLENGTH
  else if (RLENGTH != lind) fail("a list item at another indentation")
  v = l; sub(/^ *-/, "", v); v = value(v)
  if (v == "") fail("an empty list item")
  return v
}
# a glob of an area as an ERE over the whole path: * is any run but /, ** any run, **/ also none, ? one but /
function globre(g,   out, i, n, c) {
  out = ""; n = length(g)
  for (i = 1; i <= n; i++) {
    c = substr(g, i, 1)
    if (c == "*") {
      if (substr(g, i + 1, 1) == "*") {
        if (substr(g, i + 2, 1) == "/") { out = out "(.*/)?"; i += 2 }
        else { out = out ".*"; i++ }
      } else out = out "[^/]*"
    } else if (c == "?") out = out "[^/]"
    else if (index(".[](){}$+|", c)) out = out "[" c "]"
    else if (c == "^" || c == "\\") out = out "\\" c
    else out = out c
  }
  return "^" out "$"
}
function addto(kind, v) {
  if (kind == "areas") garea[name, ++gac[name]] = v
  else gon[name, ++goc[name]] = v
}
{ sub(/\r$/, "") }
/^[ \t]*$/ || /^[ \t]*#/ { next }
/^\t/ || /^ +\t/ { if (sec == "gates" || sec == "order" || sec == "areas") fail("a tab in the indentation"); next }
/^[^ ]/ {
  sec = $0; sub(/:.*/, "", sec); lst = ""; lind = ""
  if (sec == "gates") hasGates = 1
  if (sec == "order") hasOrder = 1
  if (sec == "gates" || sec == "order" || sec == "areas") {
    t = $0; sub(/^[^:]*:/, "", t); t = word(t)
    # the empty collections written for none (gates: {}, areas: {}, order: []) are read; other flow style is not
    if ((t == "{}" && sec != "order") || (t == "[]" && sec == "order")) { sec = ""; next }
    if (t != "") fail("flow style")
  }
  next
}
sec == "areas" && (/^  - / || /^  -$/ || /^    - / || /^    -$/) {
  if (area == "") fail("a glob outside an area")
  aglob[area, ++agc[area]] = item($0)
  next
}
sec == "areas" && /^  [^ ]/ {
  if (!match($0, /^  [^ :]+:/)) fail("an area that is not a name")
  area = substr($0, 3, RLENGTH - 3); lind = ""
  if (area in adef) fail("the area " area " twice")
  adef[area] = 1; agc[area] = 0; anames[++nareas] = area
  v = value(substr($0, RLENGTH + 1))
  if (v != "") aglob[area, ++agc[area]] = v
  next
}
sec == "areas" { fail("an area entry that is not a list item") }
sec == "gates" && /^  [^ ]/ {
  if (!match($0, /^  [^ :]+:/)) fail("a gate that is not a name")
  name = substr($0, 3, RLENGTH - 3); lst = ""; lind = ""
  if (word(substr($0, RLENGTH + 1)) != "") fail("flow style")
  if (name in seen) fail("the gate " name " twice")
  seen[name] = 1; names[++count] = name
  next
}
sec == "gates" && lst != "" && (/^    - / || /^    -$/ || /^      - / || /^      -$/) { addto(lst, item($0)); next }
sec == "gates" && (/^ +- / || /^ +-$/) { fail("a list item outside areas or on") }
sec == "gates" && /^    [^ ]/ {
  if (name == "") fail("a key outside a gate")
  key = $0; sub(/^ +/, "", key); sub(/:.*/, "", key)
  t = $0; sub(/^ *[^:]*:/, "", t); lst = ""; lind = ""
  if (key == "cmd") { cmd[name] = value(t); if (cmd[name] == "") fail("an empty cmd") }
  else if (key == "optional") { if (word(t) == "true") opt[name] = 1 }
  else if (key == "areas" || key == "on") {
    if ((name, key) in had) fail("the key " key " twice in the gate " name)
    had[name, key] = 1
    v = value(t)
    if (v == "") lst = key
    else addto(key, v)
  }
  else value(t)
  next
}
sec == "gates" { fail("a multi-line value") }
sec == "order" && /^  - / { o = $0; sub(/^  - +/, "", o); order[++ocount] = word(o); next }
sec == "order" { fail("an order entry that is not a list item") }
function say(s) { print "= " s }
END {
  if (bad) exit 3
  # an empty or unrelated file is no gates.yaml: it must not pass without checks
  if (!hasGates) { print "line " NR ": no gates section"; exit 3 }
  for (k = 1; k <= count; k++) if (!(names[k] in cmd)) { print "the gate " names[k] " has no cmd"; exit 3 }
  for (k = 1; k <= count; k++) for (i = 1; i <= gac[names[k]]; i++)
    if (!(garea[names[k], i] in adef)) { print "the gate " names[k] " names the area " garea[names[k], i] ", which areas: does not define"; exit 3 }
  hook = (stage == "pre-commit" || stage == "pre-push")
  filter = hook && known == "yes"
  if (filter) {
    while ((getline f < cfile) > 0) if (f != "") files[++nf] = f
    close(cfile)
    hit = ""
    for (q = 1; q <= nareas; q++) {
      a = anames[q]
      for (i = 1; i <= agc[a] && !(a in touched); i++) {
        re = globre(aglob[a, i])
        for (j = 1; j <= nf; j++) if (files[j] ~ re) { touched[a] = 1; break }
      }
      if (a in touched) hit = hit (hit == "" ? "" : ", ") a
    }
    say("changed: " (nf + 0) " file" (nf == 1 ? "" : "s") ", areas touched: " (hit == "" ? "none" : hit))
  } else if (hook) say("changed: not known (" why "), every area counts")
  else say("changed: not looked at, stage " stage " runs every gate")
  # the gates to run, in order: order when present (even empty: order: [] runs nothing), else gates
  m = 0
  if (hasOrder) {
    for (k = 1; k <= ocount; k++) if (order[k] in seen) { todo[++m] = order[k]; listed[order[k]] = 1 }
    for (k = 1; k <= count; k++) if (!(names[k] in listed)) say("skip " names[k] ": not in order")
  } else for (k = 1; k <= count; k++) todo[++m] = names[k]
  req = 0; ran = 0
  for (k = 1; k <= m; k++) {
    n = todo[k]
    if (n in opt) { say("skip " n ": optional"); continue }
    req++
    if (hook && goc[n] > 0) {
      ok = 0
      for (i = 1; i <= goc[n]; i++) if (gon[n, i] == stage) ok = 1
      if (!ok) { say("skip " n ": not on " stage); continue }
    }
    if (gac[n] == 0) why2 = "always"
    else if (!hook) why2 = "stage " stage " runs every gate"
    else if (!filter) why2 = "the changed files are not known"
    else {
      hits = ""; every = ""
      for (i = 1; i <= gac[n]; i++) {
        every = every (every == "" ? "" : ", ") garea[n, i]
        if (garea[n, i] in touched) hits = hits (hits == "" ? "" : ", ") garea[n, i]
      }
      if (hits == "") { say("skip " n ": no change in " every); continue }
      why2 = "changed in " hits
    }
    say("run " n ": " why2)
    print "> " cmd[n]
    ran++
  }
  if (req == 0) say("no required gate")
  else if (ran == 0) say("no gate runs for this change")
}
`;

const quote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/** The script. It holds no command: it reads gates.yaml every time it runs (024 S-15–S-17, spec 025 D-1). */
export function renderGateScript(): string {
  return `#!/bin/sh
# generated by reins — do not edit; \`reins update\` rewrites it. The gates are in .agents/harness/gates.yaml.
#
# Reads .agents/harness/gates.yaml, runs the checks this stage needs in order and keeps their output in
# ${GATE_LOGS}/<tree>.log, where <tree> is the tree hash of what is checked: \`git rev-parse <commit>^{tree}\`
# names a commit's log. gates.yaml is read in the shape reins writes; another shape stops the run (exit 2).
# pre-commit and pre-push run a gate only when a changed file is in one of its areas (a gate without areas
# always runs) and the stage is in its \`on\`; when the changed files cannot be told, every area counts. Any
# other stage runs every required gate. The log says which gates ran and which were skipped, and why.
# Usage: sh ${GATE_SCRIPT} <stage>   (pre-commit, pre-push, audit, or any name of your own)
stage="\${1:-manual}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "run-gates: not inside a git work tree" >&2
  exit 2
}
cd "$root" || exit 2
# pre-commit checks what is about to be committed (the index git prepared for this commit); every other
# stage checks HEAD. The checks run in the work tree, so a work tree that differs from that tree — a
# changed file left out of it, or a file git does not track and does not ignore — is "dirty", and the run
# is no evidence for it.
worktree=dirty
if [ "$stage" = pre-commit ]; then
  tree=$(git write-tree 2>/dev/null)
  if git diff --quiet 2>/dev/null; then worktree=clean; fi
else
  tree=$(git rev-parse --verify --quiet 'HEAD^{tree}')
  if git diff --quiet HEAD 2>/dev/null; then worktree=clean; fi
fi
if [ -n "$(git ls-files --others --exclude-standard 2>/dev/null)" ]; then worktree=dirty; fi
[ -n "$tree" ] || {
  echo "run-gates: cannot tell which tree is being checked" >&2
  exit 2
}
dir=${GATE_LOGS}
mkdir -p "$dir" || exit 2
log="$dir/$tree.log"
status="$dir/.status.$$"
names="$dir/.names.$$"
changed="$dir/.changed.$$"
input="$dir/.stdin.$$"
trap 'rm -f "$status" "$names" "$changed" "$input"' 0
trap 'exit 130' INT
trap 'exit 143' TERM
printf '== %s stage: %s worktree: %s\\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$worktree" >>"$log"
stop() {
  echo "run-gates: $1" >&2
  printf 'run-gates: %s\\nexit: 2\\n' "$1" >>"$log"
  exit 2
}
gates=.agents/harness/gates.yaml
[ -f "$gates" ] || stop "no $gates: nothing is checked without it"
# The changed files (spec 025 D-1): pre-commit, the index against HEAD; pre-push, each pushed ref against
# the remote's (a new branch from its merge base with the default branch, a deletion none). known=no when
# they cannot be told: every area counts then.
known=no
why=
diffnames() { git diff --name-only --no-renames -z "$@" >>"$names" 2>/dev/null; }
# the merge base of a new branch: with the remote's default branch, else main or master (not the commit itself)
mergebase() {
  for b in "refs/remotes/\${2:-origin}/HEAD" "refs/remotes/\${2:-origin}/main" "refs/remotes/\${2:-origin}/master" refs/heads/main refs/heads/master; do
    t=$(git rev-parse --verify --quiet "$b^{commit}") || continue
    [ "$t" != "$1" ] || continue
    git merge-base "$t" "$1" 2>/dev/null && return 0
  done
  return 1
}
: >"$names"
case "$stage" in
pre-commit)
  if diffnames --cached; then known=yes; else why="git diff --cached failed"; fi
  ;;
pre-push)
  # the hook's stdin is read once here and given to every gate, as it was before
  if [ -t 0 ]; then
    why="no refs: stdin is a terminal"
  else
    cat >"$input"
    known=yes
    refs=0
    while read -r lref lsha rref rsha extra; do
      [ -n "$lref" ] || continue
      refs=$((refs + 1))
      if [ -z "$rsha" ] || [ -n "$extra" ]; then known=no; why="a ref line git does not write"; break; fi
      case "$lsha" in *[!0]*) ;; *) continue ;; esac
      case "$rsha" in
      *[!0]*) base=$rsha ;;
      *) base=$(mergebase "$lsha" "$2") || { known=no; why="no merge base for the new branch $lref"; break; } ;;
      esac
      git cat-file -e "$base^{commit}" 2>/dev/null && diffnames "$base" "$lsha" || {
        known=no
        why="cannot compare $rref with $lref"
        break
      }
    done <"$input"
    if [ "$known" = yes ] && [ "$refs" -eq 0 ]; then known=no; why="no refs on stdin"; fi
  fi
  ;;
esac
if [ "$known" = yes ]; then
  # a name with a newline cannot be one line: then the files are not known
  if [ "$(tr -cd '\\n' <"$names" | wc -c | tr -cd 0-9)" != 0 ]; then
    known=no
    why="a file name with a newline"
  else
    tr '\\000' '\\n' <"$names" >"$changed"
    # a change to the gates themselves is checked by every gate, so narrowing an area cannot skip one
    if grep -qx -e '.agents/harness/gates.yaml' -e '.agents/harness/run-gates.sh' "$changed"; then
      known=no
      why="the gates themselves changed"
    fi
  fi
fi
plan=$(awk -v stage="$stage" -v known="$known" -v why="$why" -v cfile="$changed" ${quote(GATE_AWK)} "$gates") || stop "$gates $plan"
code=0
say() { printf '%s\\n' "$1" | tee -a "$log"; }
run() {
  printf '$ %s\\n' "$1" | tee -a "$log"
  {
    if [ -f "$input" ]; then sh -c "$1" <"$input" 2>&1; else sh -c "$1" 2>&1; fi
    echo $? >"$status"
  } | tee -a "$log"
  code=$(cat "$status" 2>/dev/null || echo 1)
  rm -f "$status"
  # output that did not end its last line must not run into the next record
  if [ -n "$(tail -c 1 "$log")" ]; then echo >>"$log"; fi
}
# the plan comes on fd 3, so a gate still reads the hook's own stdin
gate=
while IFS= read -r c <&3; do
  case "$c" in
  '> '*)
    if [ "$code" -eq 0 ]; then run "\${c#> }"; else say "skip $gate: an earlier gate failed"; fi
    ;;
  '= run '*)
    gate=\${c#= run }
    gate=\${gate%%:*}
    if [ "$code" -eq 0 ]; then say "\${c#= }"; fi
    ;;
  '= '*) say "\${c#= }" ;;
  esac
done 3<<GATES
$plan
GATES
printf 'exit: %s\\n' "$code" >>"$log"
exit "$code"
`;
}
