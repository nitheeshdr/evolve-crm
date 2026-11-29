'use client';

export function PrintButton() {
  return (
    <button onClick={() => window.print()} className="h-8 rounded-[8px] bg-[#242424] px-3 text-[13px] font-medium text-white">
      Print / Save as PDF
    </button>
  );
}
