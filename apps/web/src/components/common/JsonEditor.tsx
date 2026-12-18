import { useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import type * as monaco from "monaco-editor";

// Same Monaco setup as SqlEditor/MongoEditor: lazy import, useTheme-driven
// theme, explicit dispose. Used wherever a JSON document is edited inline.
export interface JsonEditorProps {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  className?: string;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  /** Monaco language id; defaults to "json". Use "sql" for raw SQL text. */
  language?: "json" | "sql";
  "aria-invalid"?: boolean;
}

export default function JsonEditor({
  value,
  onChange,
  rows = 4,
  className = "",
  id,
  placeholder,
  disabled,
  language = "json",
  "aria-invalid": ariaInvalid,
}: JsonEditorProps) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const languageRef = useRef(language);
  valueRef.current = value;
  onChangeRef.current = onChange;
  languageRef.current = language;

  const { resolvedTheme } = useTheme();
  const monacoTheme = resolvedTheme === "light" ? "light" : "vs-dark";
  const themeRef = useRef(monacoTheme);
  themeRef.current = monacoTheme;

  useEffect(() => {
    let disposed = false;
    let subscription: monaco.IDisposable | null = null;
    (async () => {
      const monaco = await import("monaco-editor");
      if (disposed || !mountRef.current) return;
      editorRef.current = monaco.editor.create(mountRef.current, {
        value: valueRef.current,
        language: languageRef.current,
        theme: themeRef.current,
        minimap: { enabled: false },
        automaticLayout: true,
        lineNumbers: "off",
        glyphMargin: false,
        folding: false,
        lineDecorationsWidth: 0,
        lineNumbersMinChars: 0,
        overviewRulerLanes: 0,
        scrollBeyondLastLine: false,
        wordWrap: "on",
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        fontSize: 12,
        tabSize: 2,
        padding: { top: 8, bottom: 8 },
        scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6 },
        readOnly: !!disabled,
      });
      subscription = editorRef.current.onDidChangeModelContent(() => {
        if (editorRef.current) onChangeRef.current(editorRef.current.getValue());
      });
    })();
    return () => {
      disposed = true;
      subscription?.dispose();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
    // Mount once; theme/value/readOnly changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    import("monaco-editor").then((m) => {
      if (live) m.editor.setTheme(monacoTheme);
    });
    return () => {
      live = false;
    };
  }, [monacoTheme]);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.getValue() !== value) editor.setValue(value);
  }, [value]);

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: !!disabled });
  }, [disabled]);

  return (
    <div
      id={id}
      title={placeholder}
      aria-invalid={ariaInvalid}
      className={`w-full max-h-[60dvh] overflow-hidden rounded-none border border-input bg-transparent text-xs outline-none focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 ${className}`}
      style={{ height: rows * 20 + 16 }}
    >
      <div ref={mountRef} className="h-full w-full" />
    </div>
  );
}
