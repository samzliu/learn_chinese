import { useMemo, useState } from "react";
import { deleteReviewItem, type ReviewItem, type Settings } from "@/lib/storage";
import { playVocabAudio } from "@/lib/api";

export default function ReviewList({
  items,
  settings: _settings,
  onOpen,
  onChange,
}: {
  items: ReviewItem[];
  settings: Settings;
  onOpen: (item: ReviewItem) => void;
  onChange: () => void | Promise<void>;
}) {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((i) =>
      [i.text, i.pinyin, i.definition].some((s) => s?.toLowerCase().includes(needle)),
    );
  }, [q, items]);

  const exportCsv = () => {
    const rows = ["text,pinyin,definition", ...items.map(csvRow)];
    const blob = new Blob([rows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chinese-tutor-review-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full flex flex-col">
      <div className="p-2 border-b flex gap-2">
        <input
          className="flex-1 border rounded px-2 py-1 text-sm"
          placeholder="Search…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          className="px-2 py-1 text-xs border rounded hover:bg-slate-50"
          onClick={exportCsv}
          disabled={items.length === 0}
        >
          Export CSV
        </button>
      </div>
      <div className="flex-1 overflow-auto divide-y">
        {filtered.length === 0 && (
          <div className="text-sm text-slate-400 p-4 text-center">No items yet.</div>
        )}
        {filtered.map((item) => (
          <div key={item.id} className="p-3 hover:bg-slate-50 group">
            <div className="flex items-start gap-2">
              <button className="text-left flex-1 min-w-0" onClick={() => onOpen(item)}>
                <div className="text-base font-medium truncate">{item.text}</div>
                <div className="text-xs text-slate-500">{item.pinyin}</div>
                <div className="text-sm text-slate-700 mt-1 line-clamp-2">{item.definition}</div>
              </button>
              <button
                title="Read aloud"
                className="shrink-0 w-7 h-7 rounded-full border text-xs flex items-center justify-center hover:bg-slate-100"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    await playVocabAudio(item.text);
                  } catch (err) {
                    alert(`Play failed: ${String(err)}`);
                  }
                }}
              >
                ▶
              </button>
            </div>
            <div className="mt-1 flex gap-2 text-xs text-slate-400">
              <span>{new Date(item.capturedAt).toLocaleDateString()}</span>
              {item.sourceTitle && (
                <a
                  className="truncate underline-offset-2 hover:underline"
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.sourceTitle}
                </a>
              )}
              <span className="flex-1" />
              <button
                className="opacity-0 group-hover:opacity-100 text-red-600 hover:underline"
                onClick={async () => {
                  await deleteReviewItem(item.id);
                  await onChange();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function csvRow(i: ReviewItem): string {
  const cell = (s: string) => `"${(s ?? "").replace(/"/g, '""')}"`;
  return [cell(i.text), cell(i.pinyin), cell(i.definition)].join(",");
}
