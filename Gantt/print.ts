// Export to PDF through the browser's own print dialog ("Save as PDF"): no library, works offline,
// and the page comes out exactly as drawn. The whole chart is printed, not just the part scrolled into view.

const PAGE_WIDTH_PX = 1050; // A4 landscape at 96 dpi, less 10 mm margins

/** Every CSS rule on the page, including the ones Fluent inserts with insertRule (they aren't in any <style> text). */
function pageCss(): string {
    const out: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
        try {
            for (const rule of Array.from(sheet.cssRules)) out.push(rule.cssText);
        } catch {
            // A stylesheet from another origin can't be read; the chart doesn't use those.
        }
    }
    return out.join("\n");
}

function esc(s: string): string {
    return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
}

/**
 * Print `chart` (the full-width timeline) inside a copy of `provider` (so the theme's colours come along).
 * Elements marked data-print-hide are left out.
 */
export function printChart(provider: HTMLElement, chart: HTMLElement, title: string, subtitle: string): void {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) {
        frame.remove();
        return;
    }
    const width = chart.scrollWidth;
    const zoom = Math.max(0.3, Math.min(1, PAGE_WIDTH_PX / width));
    doc.open();
    doc.write(
        `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>` +
            `<style>${pageCss()}</style>` +
            `<style>
                @page { size: A4 landscape; margin: 10mm; }
                html, body { margin: 0; background: #fff; }
                * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                [data-print-hide] { display: none !important; }
                .kai-print-head { font: 600 16px "Segoe UI", sans-serif; margin: 0 0 2px; }
                .kai-print-sub { font: 12px "Segoe UI", sans-serif; color: #616161; margin: 0 0 10px; }
                .kai-print-chart { zoom: ${zoom}; }
            </style></head><body></body></html>`,
    );
    doc.close();

    const head = doc.createElement("p");
    head.className = "kai-print-head";
    head.textContent = title;
    const sub = doc.createElement("p");
    sub.className = "kai-print-sub";
    sub.textContent = subtitle;
    const shell = provider.cloneNode(false) as HTMLElement;
    shell.removeAttribute("style");
    const box = doc.createElement("div");
    box.className = "kai-print-chart";
    const copy = chart.cloneNode(true) as HTMLElement;
    copy.querySelectorAll("[data-print-hide]").forEach((n) => n.remove());
    box.appendChild(copy);
    shell.appendChild(box);
    doc.body.append(head, sub, shell);

    const cleanUp = () => setTimeout(() => frame.remove(), 500);
    win.addEventListener("afterprint", cleanUp);
    // Give the copied styles a moment to apply before the print dialog takes its snapshot.
    setTimeout(() => {
        win.focus();
        win.print();
        // Some browsers don't fire afterprint for an iframe; don't leave it behind.
        setTimeout(() => frame.isConnected && frame.remove(), 60000);
    }, 300);
}
