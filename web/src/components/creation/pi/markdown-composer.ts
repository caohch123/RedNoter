export type MdFormatAction = "bold" | "italic" | "h1" | "h2" | "h3" | "ul" | "ol";

export type TextSelectionEdit = {
  value: string;
  start: number;
  end: number;
};

const INLINE_META: Record<"bold" | "italic", { marker: string; placeholder: string }> = {
  bold: { marker: "**", placeholder: "加粗文字" },
  italic: { marker: "*", placeholder: "斜体文字" },
};

const HEADING_PREFIX: Record<"h1" | "h2" | "h3", string> = {
  h1: "# ",
  h2: "## ",
  h3: "### ",
};

const ANY_PREFIX_RE = /^(#{1,6}\s+|[-*+]\s+|\d+\.\s+)/u;
const BULLET_LINE_RE = /^[-*+]\s+/u;
const ORDERED_LINE_RE = /^\d+\.\s+/u;

function toggleInline(value: string, start: number, end: number, action: "bold" | "italic"): TextSelectionEdit {
  const { marker, placeholder } = INLINE_META[action];
  const mLen = marker.length;
  const selected = value.slice(start, end);

  if (start === end) {
    // Check if cursor is directly inside empty/wrapped markers
    const before = value.slice(Math.max(0, start - mLen), start);
    const after = value.slice(end, end + mLen);
    if (before === marker && after === marker && (action !== "italic" || !value.slice(Math.max(0, start - 2), start).startsWith("**"))) {
      return {
        value: value.slice(0, start - mLen) + value.slice(end + mLen),
        start: start - mLen,
        end: start - mLen,
      };
    }
    const inserted = `${marker}${placeholder}${marker}`;
    return {
      value: value.slice(0, start) + inserted + value.slice(end),
      start: start + mLen,
      end: start + mLen + placeholder.length,
    };
  }

  // Case 1: selection itself includes outer markers
  if (
    selected.length >= mLen * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker) &&
    (action !== "italic" || (!selected.startsWith("**") && !selected.endsWith("**")))
  ) {
    const inner = selected.slice(mLen, selected.length - mLen);
    return {
      value: value.slice(0, start) + inner + value.slice(end),
      start,
      end: start + inner.length,
    };
  }

  // Case 2: markers sit immediately outside selection
  const outerBefore = value.slice(Math.max(0, start - mLen), start);
  const outerAfter = value.slice(end, end + mLen);
  if (
    outerBefore === marker &&
    outerAfter === marker &&
    (action !== "italic" || (value[start - 2] !== "*" && value[end + 1] !== "*"))
  ) {
    return {
      value: value.slice(0, start - mLen) + selected + value.slice(end + mLen),
      start: start - mLen,
      end: end - mLen,
    };
  }

  return {
    value: value.slice(0, start) + marker + selected + marker + value.slice(end),
    start: start + mLen,
    end: end + mLen,
  };
}

function toggleLinePrefix(
  value: string,
  start: number,
  end: number,
  action: "h1" | "h2" | "h3" | "ul" | "ol",
): TextSelectionEdit {
  const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const endLineBreak = value.indexOf("\n", end);
  const blockEnd = endLineBreak === -1 ? value.length : endLineBreak;
  const block = value.slice(lineStart, blockEnd);
  const lines = block.split("\n");

  const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
  const targetLines = nonEmptyLines.length > 0 ? lines : [""];

  let nextLines: string[];

  if (action === "h1" || action === "h2" || action === "h3") {
    const prefix = HEADING_PREFIX[action];
    const allHave = targetLines.every((line) => line.startsWith(prefix));
    nextLines = targetLines.map((line) => {
      if (allHave) return line.slice(prefix.length);
      return prefix + line.replace(ANY_PREFIX_RE, "");
    });
  } else if (action === "ul") {
    const allHave = targetLines.every((line) => line.trim().length === 0 || BULLET_LINE_RE.test(line));
    nextLines = targetLines.map((line) => {
      if (allHave) return line.replace(BULLET_LINE_RE, "");
      if (line.trim().length === 0 && targetLines.length > 1) return line;
      return `- ${line.replace(ANY_PREFIX_RE, "")}`;
    });
  } else {
    const allHave = targetLines.every((line) => line.trim().length === 0 || ORDERED_LINE_RE.test(line));
    let n = 1;
    nextLines = targetLines.map((line) => {
      if (allHave) return line.replace(ORDERED_LINE_RE, "");
      if (line.trim().length === 0 && targetLines.length > 1) return line;
      const out = `${n}. ${line.replace(ANY_PREFIX_RE, "")}`;
      n += 1;
      return out;
    });
  }

  const nextBlock = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + nextBlock + value.slice(blockEnd);

  if (start === end) {
    // Keep cursor near same relative offset within its line
    const firstOldLen = lines[0]?.length ?? 0;
    const firstNewLen = nextLines[0]?.length ?? 0;
    const delta = firstNewLen - firstOldLen;
    const pos = Math.max(lineStart, start + delta);
    return { value: nextValue, start: pos, end: pos };
  }

  return {
    value: nextValue,
    start: lineStart,
    end: lineStart + nextBlock.length,
  };
}

export function applyMarkdownFormat(
  value: string,
  start: number,
  end: number,
  action: MdFormatAction,
): TextSelectionEdit {
  const safeStart = Math.max(0, Math.min(start, value.length));
  const safeEnd = Math.max(safeStart, Math.min(end, value.length));
  if (action === "bold" || action === "italic") {
    return toggleInline(value, safeStart, safeEnd, action);
  }
  return toggleLinePrefix(value, safeStart, safeEnd, action);
}

export function continueMarkdownListOnEnter(
  value: string,
  start: number,
  end: number,
): TextSelectionEdit | null {
  if (start !== end) return null;
  const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const lineToCursor = value.slice(lineStart, start);

  const ulMatch = lineToCursor.match(/^(\s*)([-*])\s+(.*)$/u);
  if (ulMatch) {
    const [, indent, bullet, content] = ulMatch;
    if (!content.trim() && value.slice(start).split("\n")[0].trim() === "") {
      // Exit empty list item
      const nextValue = value.slice(0, lineStart) + value.slice(start);
      return { value: nextValue, start: lineStart, end: lineStart };
    }
    const insertion = `\n${indent}${bullet} `;
    return {
      value: value.slice(0, start) + insertion + value.slice(start),
      start: start + insertion.length,
      end: start + insertion.length,
    };
  }

  const olMatch = lineToCursor.match(/^(\s*)(\d+)\.\s+(.*)$/u);
  if (olMatch) {
    const [, indent, numStr, content] = olMatch;
    if (!content.trim() && value.slice(start).split("\n")[0].trim() === "") {
      const nextValue = value.slice(0, lineStart) + value.slice(start);
      return { value: nextValue, start: lineStart, end: lineStart };
    }
    const nextNum = Number(numStr) + 1;
    const insertion = `\n${indent}${nextNum}. `;
    return {
      value: value.slice(0, start) + insertion + value.slice(start),
      start: start + insertion.length,
      end: start + insertion.length,
    };
  }

  return null;
}
