import React from "react";

interface MarkdownViewProps {
  content: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="font-mono text-[0.88em] px-1.5 py-0.5 rounded bg-light-surface-container dark:bg-dark-surface-container-high text-light-primary dark:text-dark-primary"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

export const MarkdownView: React.FC<MarkdownViewProps> = ({ content, className = "" }) => {
  const lines = content.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trimEnd();

    if (line.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimEnd().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      elements.push(
        <pre
          key={blockKey++}
          className="my-3 p-3.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto font-mono text-xs leading-relaxed text-light-on-surface dark:text-dark-on-surface"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.startsWith("### ")) {
      elements.push(
        <h4
          key={blockKey++}
          className="font-title text-base font-semibold text-light-on-surface dark:text-dark-on-surface mt-4 mb-1.5"
        >
          {renderInline(line.slice(4))}
        </h4>
      );
      i++;
      continue;
    }

    if (line.startsWith("## ")) {
      elements.push(
        <h3
          key={blockKey++}
          className="font-headline text-lg font-bold text-light-on-surface dark:text-dark-on-surface mt-5 mb-2 pb-1 border-b border-light-outline-variant/60 dark:border-dark-outline-variant"
        >
          {renderInline(line.slice(3))}
        </h3>
      );
      i++;
      continue;
    }

    if (line.startsWith("# ")) {
      elements.push(
        <h2
          key={blockKey++}
          className="font-headline text-xl font-bold text-light-on-surface dark:text-dark-on-surface mt-4 mb-2"
        >
          {renderInline(line.slice(2))}
        </h2>
      );
      i++;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trimEnd())) {
        items.push(lines[i].trimEnd().replace(/^[-*]\s+/, ""));
        i++;
      }
      elements.push(
        <ul key={blockKey++} className="my-2 pl-5 list-disc space-y-1.5 text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trimEnd())) {
        items.push(lines[i].trimEnd().replace(/^\d+\.\s+/, ""));
        i++;
      }
      elements.push(
        <ol key={blockKey++} className="my-2 pl-5 list-decimal space-y-1.5 text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (line.trim() === "---") {
      elements.push(
        <hr key={blockKey++} className="my-4 border-light-outline-variant dark:border-dark-outline-variant" />
      );
      i++;
      continue;
    }

    elements.push(
      <p key={blockKey++} className="my-2 text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className={`space-y-1 ${className}`}>{elements}</div>;
};
