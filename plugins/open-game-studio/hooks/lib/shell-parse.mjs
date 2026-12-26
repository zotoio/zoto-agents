/**
 * Splits a shell command line into the separate commands it would run, so a rule can judge each one alone.
 *
 * Understands quotes, escapes, comments, redirects, here-documents, `$( )`, backticks, `<( )`, `( )` and every
 * separator (; & && || | and newline). Unfinished syntax ends at the end of the text. The only input it rejects,
 * by throwing, is nesting deeper than MAX_DEPTH, which no ordinary command needs and which is slow to check.
 * This is a safety net for ordinary command lines, not a sandbox. It cannot see inside a script file or follow
 * a command name that another program computes.
 *
 * Command: {
 *   op, after      separator before and after it ("" at either end)
 *   words          [{ text, raw, subs: [{ kind: "run" | "in" | "out", commands }] }]
 *   redirects      [{ op, word }]
 *   groups         command lists written in ( )
 *   scripts        here-document bodies and comments, which another program or shell might still run
 * }
 */
const SEPARATORS = ["&&", "||", "|&", ";;", ";", "|", "&", "\n"];
const REDIRECTS = ["<<<", "<<-", "&>>", "<<", ">>", "<>", "<&", ">&", ">|", "&>", "<", ">"];
const MAX_DEPTH = 40;
const ESCAPES = { n: "\n", t: "\t", r: "\r", e: "\x1b" };

const decodeAnsi = (text) =>
  text.replace(/\\(?:x([0-9a-fA-F]{1,2})|([0-7]{1,3})|([\s\S]))/g, (_, hex, octal, char) =>
    hex ? String.fromCharCode(parseInt(hex, 16)) : octal ? String.fromCharCode(parseInt(octal, 8)) : (ESCAPES[char] ?? char)
  );

export function parseShell(source, depth = 0) {
  if (depth > MAX_DEPTH) throw new Error("shell command is nested too deeply");
  const s = source.replace(/\r\n/g, "\n");
  let pos = 0;

  const newCommand = (op) => ({ op, after: "", words: [], redirects: [], groups: [], scripts: [] });

  function readBackticks() {
    let inner = "";
    pos++;
    while (pos < s.length && s[pos] !== "`") {
      if (s[pos] === "\\" && "`\\$".includes(s[pos + 1] ?? " ")) pos++;
      inner += s[pos++] ?? "";
    }
    pos++;
    return parseShell(inner, depth + 1);
  }

  function readWord() {
    const start = pos;
    const subs = [];
    let text = "";
    const substitution = () => {
      if (s[pos] === "`") subs.push({ kind: "run", commands: readBackticks() });
      else {
        const kind = { $: "run", "<": "in", ">": "out" }[s[pos]];
        pos += 2;
        subs.push({ kind, commands: readList(true) });
      }
      text += "$()";
    };

    while (pos < s.length) {
      const c = s[pos];
      if (c === "\\") {
        if (s[pos + 1] !== "\n") text += s[pos + 1] ?? "";
        pos += 2;
      } else if (c === "'" || (c === "$" && s[pos + 1] === "'")) {
        const ansi = c === "$";
        pos += ansi ? 2 : 1;
        const from = pos;
        while (pos < s.length && s[pos] !== "'") pos += ansi && s[pos] === "\\" ? 2 : 1;
        text += ansi ? decodeAnsi(s.slice(from, pos)) : s.slice(from, pos);
        pos++;
      } else if (c === '"') {
        pos++;
        while (pos < s.length && s[pos] !== '"') {
          if (s[pos] === "\\" && '"\\$`\n'.includes(s[pos + 1] ?? " ")) {
            if (s[pos + 1] !== "\n") text += s[pos + 1];
            pos += 2;
          } else if (s[pos] === "`" || (s[pos] === "$" && s[pos + 1] === "(")) substitution();
          else text += s[pos++];
        }
        pos++;
      } else if (c === "`" || ("$<>".includes(c) && s[pos + 1] === "(")) substitution();
      else if (/[\s;&|<>()]/.test(c)) break;
      else {
        text += c;
        pos++;
      }
    }
    return { text, raw: s.slice(start, pos), subs };
  }

  const skipBlanks = () => {
    while (pos < s.length) {
      if (s[pos] === "\\" && s[pos + 1] === "\n") pos += 2;
      else if (s[pos] !== "\n" && /\s/.test(s[pos])) pos++;
      else return;
    }
  };

  function readList(inParens = false) {
    if (++depth > MAX_DEPTH) throw new Error("shell command is nested too deeply");
    const list = [];
    let command = newCommand("");
    let waiting = [];

    const finish = (separator) => {
      command.after = separator;
      const empty = command.words.length + command.redirects.length + command.groups.length + command.scripts.length === 0;
      // A line break after `&&` or `|` continues the same chain, so the earlier separator still counts.
      const op = empty && separator === "\n" ? command.op || separator : separator;
      if (!empty) list.push(command);
      command = newCommand(op);
    };

    while (pos < s.length) {
      skipBlanks();
      if (pos >= s.length) break;
      const c = s[pos];

      if (c === "#") {
        const end = s.indexOf("\n", pos);
        command.scripts.push(s.slice(pos + 1, end === -1 ? s.length : end));
        pos = end === -1 ? s.length : end;
        continue;
      }
      if (c === ")") {
        pos++;
        if (inParens) break;
        finish(";");
        continue;
      }
      if (c === "(") {
        pos++;
        command.groups.push(readList(true));
        continue;
      }
      const redirect = s[pos + 1] === "(" ? undefined : REDIRECTS.find((r) => s.startsWith(r, pos));
      if (redirect) {
        // `2>file`: the number belongs to the redirect, not to the arguments.
        const last = command.words.at(-1);
        if (last && /^\d$/.test(last.raw) && last.end === pos) command.words.pop();
        pos += redirect.length;
        skipBlanks();
        const word = readWord();
        command.redirects.push({ op: redirect, word });
        if (redirect === "<<" || redirect === "<<-") waiting.push({ command, end: word.text, tabs: redirect === "<<-" });
        continue;
      }
      const separator = SEPARATORS.find((x) => s.startsWith(x, pos));
      if (separator) {
        pos += separator.length;
        finish(separator);
        if (separator === "\n") {
          for (const doc of waiting) {
            const body = [];
            while (pos < s.length) {
              const end = s.indexOf("\n", pos);
              const line = s.slice(pos, end === -1 ? s.length : end);
              pos = end === -1 ? s.length : end + 1;
              if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.end) break;
              body.push(line);
            }
            doc.command.scripts.push(body.join("\n"));
          }
          waiting = [];
        }
        continue;
      }
      const word = readWord();
      if (word.raw === "") pos++;
      else command.words.push({ ...word, end: pos });
    }
    finish("");
    depth--;
    return list;
  }

  const commands = [];
  while (pos < s.length) commands.push(...readList());
  return commands;
}
