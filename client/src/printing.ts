export type PrintableDocumentType =
  | "cash_sale_invoice"
  | "credit_sale_invoice"
  | "purchase_order"
  | "report";

export interface DocumentSectionTemplate {
  id: string;
  label: string;
  visible: boolean;
  kind: "built_in" | "custom";
  content?: string;
}

export interface DocumentTemplate {
  title: string;
  paperSize: "A4" | "Letter";
  orientation: "portrait" | "landscape";
  marginMm: number;
  fontFamily: "Inter" | "Arial" | "Georgia" | "Courier";
  fontSize: number;
  accentColor: string;
  headerStyle: "classic" | "boxed" | "compact";
  showLogoBox: boolean;
  watermark: string;
  footerText: string;
  sections: DocumentSectionTemplate[];
}

export type DocumentTemplates = Record<PrintableDocumentType, DocumentTemplate>;

export interface PrintableItem {
  description: string;
  partNumber?: number | string;
  quantity?: number | string;
  unitPrice?: number | string;
  amount?: number | string;
  note?: string;
  narration?: string;
}

export interface PrintableSummaryRow {
  label: string;
  value: string;
  emphasis?: boolean;
  negative?: boolean;
}

export interface PrintableMetaRow {
  label: string;
  value: string;
}

export interface PrintableReportGroup {
  title: string;
  rows: PrintableSummaryRow[];
}

export interface PrintableDocumentData {
  type: PrintableDocumentType;
  title: string;
  number?: string;
  status?: string;
  date?: string;
  dueDate?: string;
  partyLabel?: string;
  partyName?: string;
  secondaryPartyLabel?: string;
  secondaryPartyName?: string;
  departmentName?: string;
  items?: PrintableItem[];
  summaryRows?: PrintableSummaryRow[];
  meta?: PrintableMetaRow[];
  notes?: string;
  reportGroups?: PrintableReportGroup[];
  linkedDocuments?: PrintableDocumentData[];
}

export interface PrintOptions {
  showPartNumber: boolean;
  showNarration: boolean;
  dateFrom: string;
  dateTo: string;
  printLinkedDocuments: boolean;
}

interface PrintSettings {
  company_name?: string;
  company_tagline?: string;
  company_address?: string;
  company_phone?: string;
  company_email?: string;
  accent_color?: string;
  document_templates?: Partial<DocumentTemplates>;
}

const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  showPartNumber: true,
  showNarration: true,
  dateFrom: "",
  dateTo: "",
  printLinkedDocuments: false,
};

export const DOCUMENT_TYPE_OPTIONS: {
  id: PrintableDocumentType;
  label: string;
  description: string;
}[] = [
  {
    id: "cash_sale_invoice",
    label: "Cash Sales Invoice",
    description: "Printed cash sale receipts and draft sale invoices",
  },
  {
    id: "credit_sale_invoice",
    label: "Credit Sale Invoice",
    description: "Customer credit invoices and receivable statements",
  },
  {
    id: "purchase_order",
    label: "Purchase Order",
    description: "Supplier purchase order and receiving documents",
  },
  {
    id: "report",
    label: "Reports",
    description: "Accounting, ledger, sales, and management reports",
  },
];

const INVOICE_SECTIONS: DocumentSectionTemplate[] = [
  { id: "header", label: "Header", visible: true, kind: "built_in" },
  {
    id: "document_info",
    label: "Document Information",
    visible: true,
    kind: "built_in",
  },
  { id: "parties", label: "Customer / Supplier", visible: true, kind: "built_in" },
  { id: "items", label: "Line Items", visible: true, kind: "built_in" },
  { id: "totals", label: "Totals", visible: true, kind: "built_in" },
  { id: "notes", label: "Notes", visible: true, kind: "built_in" },
  { id: "signatures", label: "Signatures", visible: true, kind: "built_in" },
  { id: "footer", label: "Footer", visible: true, kind: "built_in" },
];

const REPORT_SECTIONS: DocumentSectionTemplate[] = [
  { id: "header", label: "Header", visible: true, kind: "built_in" },
  {
    id: "document_info",
    label: "Report Information",
    visible: true,
    kind: "built_in",
  },
  { id: "report_body", label: "Report Body", visible: true, kind: "built_in" },
  { id: "notes", label: "Notes", visible: true, kind: "built_in" },
  { id: "footer", label: "Footer", visible: true, kind: "built_in" },
];

const DEFAULTS: Record<PrintableDocumentType, Omit<DocumentTemplate, "title" | "sections">> = {
  cash_sale_invoice: {
    paperSize: "A4",
    orientation: "portrait",
    marginMm: 12,
    fontFamily: "Inter",
    fontSize: 12,
    accentColor: "#2563eb",
    headerStyle: "classic",
    showLogoBox: true,
    watermark: "",
    footerText: "Thank you for your business.",
  },
  credit_sale_invoice: {
    paperSize: "A4",
    orientation: "portrait",
    marginMm: 12,
    fontFamily: "Inter",
    fontSize: 12,
    accentColor: "#2563eb",
    headerStyle: "boxed",
    showLogoBox: true,
    watermark: "",
    footerText: "Payment is due according to the invoice terms.",
  },
  purchase_order: {
    paperSize: "A4",
    orientation: "portrait",
    marginMm: 12,
    fontFamily: "Inter",
    fontSize: 12,
    accentColor: "#0f766e",
    headerStyle: "boxed",
    showLogoBox: true,
    watermark: "",
    footerText: "Authorized purchase orders must be confirmed by the supplier.",
  },
  report: {
    paperSize: "A4",
    orientation: "portrait",
    marginMm: 10,
    fontFamily: "Inter",
    fontSize: 11,
    accentColor: "#334155",
    headerStyle: "compact",
    showLogoBox: false,
    watermark: "",
    footerText: "Generated from Daryeel ERP.",
  },
};

export const DEFAULT_DOCUMENT_TEMPLATES: DocumentTemplates = {
  cash_sale_invoice: {
    ...DEFAULTS.cash_sale_invoice,
    title: "Cash Sales Invoice",
    sections: INVOICE_SECTIONS,
  },
  credit_sale_invoice: {
    ...DEFAULTS.credit_sale_invoice,
    title: "Credit Sale Invoice",
    sections: INVOICE_SECTIONS,
  },
  purchase_order: {
    ...DEFAULTS.purchase_order,
    title: "Purchase Order",
    sections: INVOICE_SECTIONS,
  },
  report: {
    ...DEFAULTS.report,
    title: "Report",
    sections: REPORT_SECTIONS,
  },
};

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function money(value: number | string | undefined | null) {
  return currency.format(Number(value || 0));
}

function text(value: unknown) {
  return String(value ?? "");
}

function documentMatchesDateRange(
  document: PrintableDocumentData,
  options: PrintOptions,
) {
  const date = document.date?.slice(0, 10);
  if (!date) return true;
  if (options.dateFrom && date < options.dateFrom) return false;
  if (options.dateTo && date > options.dateTo) return false;
  return true;
}

function requestPrintOptions(document: PrintableDocumentData): Promise<PrintOptions | null> {
  const linkedCount = document.linkedDocuments?.length || 0;

  return new Promise((resolve) => {
    const overlay = window.document.createElement("div");
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 999999;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(15, 23, 42, .55);
      padding: 18px;
      font-family: Inter, Arial, sans-serif;
    `;
    overlay.innerHTML = `
      <form style="width:min(520px,100%);background:#fff;border-radius:16px;box-shadow:0 24px 80px rgba(15,23,42,.28);overflow:hidden;">
        <div style="padding:18px 20px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">
          <p style="margin:0;color:#0f172a;font-size:18px;font-weight:900;">Print Options</p>
          <p style="margin:4px 0 0;color:#64748b;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;">${escapeHtml(document.title)}${document.number ? ` / ${escapeHtml(document.number)}` : ""}</p>
        </div>
        <div style="display:grid;gap:14px;padding:18px 20px;">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:16px;border:1px solid #e2e8f0;border-radius:12px;padding:12px;">
            <span>
              <strong style="display:block;color:#0f172a;font-size:13px;">Show part number</strong>
              <small style="display:block;color:#64748b;font-size:11px;margin-top:2px;">Print part id/number under each line item.</small>
            </span>
            <input name="showPartNumber" type="checkbox" checked style="width:18px;height:18px;" />
          </label>
          <label style="display:flex;align-items:center;justify-content:space-between;gap:16px;border:1px solid #e2e8f0;border-radius:12px;padding:12px;">
            <span>
              <strong style="display:block;color:#0f172a;font-size:13px;">Show narration</strong>
              <small style="display:block;color:#64748b;font-size:11px;margin-top:2px;">Print notes, narration, returned quantities, and footer notes.</small>
            </span>
            <input name="showNarration" type="checkbox" checked style="width:18px;height:18px;" />
          </label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <label style="display:grid;gap:6px;color:#64748b;font-size:10px;font-weight:900;text-transform:uppercase;">
              Date From
              <input name="dateFrom" type="date" style="height:40px;border:1px solid #cbd5e1;border-radius:10px;padding:0 10px;font-weight:800;color:#0f172a;" />
            </label>
            <label style="display:grid;gap:6px;color:#64748b;font-size:10px;font-weight:900;text-transform:uppercase;">
              Date To
              <input name="dateTo" type="date" style="height:40px;border:1px solid #cbd5e1;border-radius:10px;padding:0 10px;font-weight:800;color:#0f172a;" />
            </label>
          </div>
          ${
            linkedCount
              ? `<label style="display:flex;align-items:center;justify-content:space-between;gap:16px;border:1px solid #dbeafe;background:#eff6ff;border-radius:12px;padding:12px;">
                  <span>
                    <strong style="display:block;color:#1d4ed8;font-size:13px;">Print individual documents</strong>
                    <small style="display:block;color:#3b82f6;font-size:11px;margin-top:2px;">Print ${linkedCount} linked invoice/document(s), each on a new page.</small>
                  </span>
                  <input name="printLinkedDocuments" type="checkbox" style="width:18px;height:18px;" />
                </label>`
              : ""
          }
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;padding:14px 20px;border-top:1px solid #e2e8f0;background:#f8fafc;">
          <button type="button" data-action="cancel" style="height:40px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#475569;font-weight:900;padding:0 16px;">Cancel</button>
          <button type="submit" style="height:40px;border:none;border-radius:10px;background:#2563eb;color:#fff;font-weight:900;padding:0 18px;">Print</button>
        </div>
      </form>
    `;

    const close = (value: PrintOptions | null) => {
      overlay.remove();
      resolve(value);
    };
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close(null);
    });
    overlay
      .querySelector("[data-action='cancel']")
      ?.addEventListener("click", () => close(null));
    overlay.querySelector("form")?.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = event.currentTarget as HTMLFormElement;
      const data = new FormData(form);
      close({
        showPartNumber: data.get("showPartNumber") === "on",
        showNarration: data.get("showNarration") === "on",
        dateFrom: text(data.get("dateFrom")),
        dateTo: text(data.get("dateTo")),
        printLinkedDocuments: data.get("printLinkedDocuments") === "on",
      });
    });
    window.document.body.appendChild(overlay);
  });
}

function escapeHtml(value: unknown) {
  return text(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function cloneSections(sections: DocumentSectionTemplate[]) {
  return sections.map((section) => ({ ...section }));
}

function defaultSections(type: PrintableDocumentType) {
  return cloneSections(type === "report" ? REPORT_SECTIONS : INVOICE_SECTIONS);
}

function mergeSections(
  type: PrintableDocumentType,
  saved?: DocumentSectionTemplate[],
) {
  const defaults = defaultSections(type);
  if (!Array.isArray(saved)) return defaults;

  const defaultById = new Map(defaults.map((section) => [section.id, section]));
  const used = new Set<string>();
  const merged = saved
    .filter((section) => section && typeof section.id === "string")
    .map((section) => {
      used.add(section.id);
      const fallback =
        defaultById.get(section.id) ||
        ({
          id: section.id,
          label: section.label || "Custom Section",
          visible: true,
          kind: "custom",
          content: "",
        } satisfies DocumentSectionTemplate);
      return { ...fallback, ...section };
    });

  for (const section of defaults) {
    if (!used.has(section.id)) merged.push(section);
  }

  return merged;
}

export function mergeDocumentTemplates(saved?: Partial<DocumentTemplates> | null) {
  const merged = structuredClone(DEFAULT_DOCUMENT_TEMPLATES) as DocumentTemplates;
  if (!saved || typeof saved !== "object") return merged;

  for (const option of DOCUMENT_TYPE_OPTIONS) {
    const savedTemplate = saved[option.id];
    if (!savedTemplate || typeof savedTemplate !== "object") continue;
    merged[option.id] = {
      ...merged[option.id],
      ...savedTemplate,
      sections: mergeSections(option.id, savedTemplate.sections),
    };
  }

  return merged;
}

function applyPlaceholders(
  content: string,
  document: PrintableDocumentData,
  settings: PrintSettings,
) {
  const replacements: Record<string, string> = {
    company_name: settings.company_name || "DARYEEL ERP",
    company_phone: settings.company_phone || "",
    company_email: settings.company_email || "",
    company_address: settings.company_address || "",
    document_title: document.title,
    document_number: document.number || "",
    document_date: document.date || "",
    due_date: document.dueDate || "",
    status: document.status || "",
    party_name: document.partyName || "",
    department: document.departmentName || "",
    total:
      document.summaryRows?.find((row) => row.emphasis)?.value ||
      document.summaryRows?.at(-1)?.value ||
      "",
  };

  return content.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key) =>
    escapeHtml(replacements[key] ?? ""),
  );
}

function renderHeader(
  document: PrintableDocumentData,
  settings: PrintSettings,
  template: DocumentTemplate,
) {
  const companyName = settings.company_name || "DARYEEL ERP";
  const title = document.title || template.title;
  const styleClass = `header ${template.headerStyle}`;
  return `
    <section class="${styleClass}">
      <div class="company-side">
        ${
          template.showLogoBox
            ? `<div class="logo-box">${escapeHtml(companyName.charAt(0).toUpperCase())}</div>`
            : ""
        }
        <div>
          <h1>${escapeHtml(companyName)}</h1>
          <p>${escapeHtml(settings.company_tagline || "Inventory and Accounting")}</p>
          <p class="muted">${escapeHtml(settings.company_address || "")}</p>
        </div>
      </div>
      <div class="document-side">
        <h2>${escapeHtml(title)}</h2>
        ${document.number ? `<p class="doc-number">${escapeHtml(document.number)}</p>` : ""}
        ${document.status ? `<p class="status">${escapeHtml(document.status)}</p>` : ""}
      </div>
    </section>
  `;
}

function renderDocumentInfo(document: PrintableDocumentData) {
  const rows: PrintableMetaRow[] = [
    document.date ? { label: "Date", value: document.date } : null,
    document.dueDate ? { label: "Due Date", value: document.dueDate } : null,
    document.number ? { label: "Document No.", value: document.number } : null,
    document.departmentName
      ? { label: "Department", value: document.departmentName }
      : null,
    document.status ? { label: "Status", value: document.status } : null,
    ...(document.meta || []),
  ].filter(Boolean) as PrintableMetaRow[];

  if (!rows.length) return "";
  return `
    <section>
      <div class="section-title">Document Information</div>
      <div class="meta-grid">
        ${rows
          .map(
            (row) => `
              <div class="meta-cell">
                <span>${escapeHtml(row.label)}</span>
                <strong>${escapeHtml(row.value)}</strong>
              </div>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderParties(document: PrintableDocumentData) {
  const parties = [
    document.partyName
      ? {
          label: document.partyLabel || "Customer",
          value: document.partyName,
        }
      : null,
    document.secondaryPartyName
      ? {
          label: document.secondaryPartyLabel || "Reference",
          value: document.secondaryPartyName,
        }
      : null,
  ].filter(Boolean) as { label: string; value: string }[];

  if (!parties.length) return "";
  return `
    <section>
      <div class="party-grid">
        ${parties
          .map(
            (party) => `
              <div class="party-box">
                <span>${escapeHtml(party.label)}</span>
                <strong>${escapeHtml(party.value)}</strong>
              </div>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderItems(document: PrintableDocumentData, options: PrintOptions) {
  const items = document.items || [];
  if (!items.length) return "";
  return `
    <section>
      <div class="section-title">Line Items</div>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Description</th>
            <th class="right">Qty</th>
            <th class="right">Unit Price</th>
            <th class="right">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${items
            .map(
              (item, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>
                    <strong>${escapeHtml(item.description)}</strong>
                    ${
                      options.showPartNumber && item.partNumber
                        ? `<small>Part No: ${escapeHtml(item.partNumber)}</small>`
                        : ""
                    }
                    ${
                      options.showNarration && (item.narration || item.note)
                        ? `<small>${escapeHtml(item.narration || item.note)}</small>`
                        : ""
                    }
                  </td>
                  <td class="right">${escapeHtml(item.quantity ?? "")}</td>
                  <td class="right">${item.unitPrice === undefined ? "" : money(item.unitPrice)}</td>
                  <td class="right">${item.amount === undefined ? "" : money(item.amount)}</td>
                </tr>
              `,
            )
            .join("")}
        </tbody>
      </table>
    </section>
  `;
}

function renderTotals(document: PrintableDocumentData) {
  const rows = document.summaryRows || [];
  if (!rows.length) return "";
  return `
    <section class="totals-section">
      <div class="totals-box">
        ${rows
          .map(
            (row) => `
              <div class="total-row ${row.emphasis ? "emphasis" : ""} ${row.negative ? "negative" : ""}">
                <span>${escapeHtml(row.label)}</span>
                <strong>${escapeHtml(row.value)}</strong>
              </div>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderNotes(
  document: PrintableDocumentData,
  template: DocumentTemplate,
  options: PrintOptions,
) {
  if (!options.showNarration) return "";
  const notes = document.notes || template.footerText;
  if (!notes) return "";
  return `
    <section>
      <div class="section-title">Notes</div>
      <div class="notes">${escapeHtml(notes)}</div>
    </section>
  `;
}

function renderSignatures() {
  return `
    <section>
      <div class="signature-grid">
        <div><span>Prepared By</span></div>
        <div><span>Checked By</span></div>
        <div><span>Received By</span></div>
      </div>
    </section>
  `;
}

function renderFooter(settings: PrintSettings, template: DocumentTemplate) {
  const contact = [
    settings.company_phone,
    settings.company_email,
    settings.company_address,
  ]
    .filter(Boolean)
    .join(" | ");
  return `
    <footer>
      <p>${escapeHtml(template.footerText)}</p>
      ${contact ? `<p>${escapeHtml(contact)}</p>` : ""}
    </footer>
  `;
}

function renderReportBody(document: PrintableDocumentData) {
  const groups = document.reportGroups || [];
  if (!groups.length) return "";
  return `
    <section>
      <div class="report-grid">
        ${groups
          .map(
            (group) => `
              <div class="report-group">
                <h3>${escapeHtml(group.title)}</h3>
                ${group.rows
                  .map(
                    (row) => `
                      <div class="report-row ${row.emphasis ? "emphasis" : ""} ${row.negative ? "negative" : ""}">
                        <span>${escapeHtml(row.label)}</span>
                        <strong>${escapeHtml(row.value)}</strong>
                      </div>
                    `,
                  )
                  .join("")}
              </div>
            `,
          )
          .join("")}
      </div>
    </section>
  `;
}

function renderSection(
  section: DocumentSectionTemplate,
  document: PrintableDocumentData,
  settings: PrintSettings,
  template: DocumentTemplate,
  options: PrintOptions,
) {
  if (!section.visible) return "";
  if (section.kind === "custom") {
    return `
      <section>
        <div class="section-title">${escapeHtml(section.label || "Custom Section")}</div>
        <div class="custom-section">${applyPlaceholders(section.content || "", document, settings)}</div>
      </section>
    `;
  }

  switch (section.id) {
    case "header":
      return renderHeader(document, settings, template);
    case "document_info":
      return renderDocumentInfo(document);
    case "parties":
      return renderParties(document);
    case "items":
      return renderItems(document, options);
    case "totals":
      return renderTotals(document);
    case "notes":
      return renderNotes(document, template, options);
    case "signatures":
      return renderSignatures();
    case "footer":
      return renderFooter(settings, template);
    case "report_body":
      return renderReportBody(document);
    default:
      return "";
  }
}

export function renderPrintableDocumentHtml(
  type: PrintableDocumentType,
  document: PrintableDocumentData,
  settings: PrintSettings,
  printOptions: Partial<PrintOptions> = {},
) {
  const options = { ...DEFAULT_PRINT_OPTIONS, ...printOptions };
  const templates = mergeDocumentTemplates(settings.document_templates);
  const template = {
    ...templates[type],
    accentColor: templates[type].accentColor || settings.accent_color || "#2563eb",
  };
  const family =
    template.fontFamily === "Inter"
      ? "Inter, Arial, sans-serif"
      : template.fontFamily;
  const body = template.sections
    .map((section) =>
      renderSection(section, document, settings, template, options),
    )
    .join("");

  return `<!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(document.title)}</title>
        <style>
          @page {
            size: ${template.paperSize} ${template.orientation};
            margin: ${template.marginMm}mm;
          }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            color: #0f172a;
            font-family: ${family};
            font-size: ${template.fontSize}px;
            background: #fff;
          }
          .print-page {
            position: relative;
            min-height: 100vh;
          }
          .watermark {
            position: fixed;
            top: 42%;
            left: 50%;
            transform: translate(-50%, -50%) rotate(-24deg);
            font-size: 72px;
            font-weight: 900;
            color: rgba(15, 23, 42, .055);
            letter-spacing: 8px;
            text-transform: uppercase;
            pointer-events: none;
            white-space: nowrap;
          }
          section { margin-bottom: 18px; break-inside: avoid; }
          .header {
            display: flex;
            justify-content: space-between;
            gap: 28px;
            border-bottom: 3px solid ${template.accentColor};
            padding-bottom: 18px;
          }
          .header.boxed {
            border: 1px solid #dbe3ef;
            border-top: 6px solid ${template.accentColor};
            padding: 18px;
          }
          .header.compact {
            align-items: center;
            padding-bottom: 10px;
          }
          .company-side {
            display: flex;
            gap: 14px;
            align-items: flex-start;
            min-width: 0;
          }
          .logo-box {
            width: 52px;
            height: 52px;
            border-radius: 10px;
            background: ${template.accentColor};
            color: #fff;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 24px;
            font-weight: 900;
            flex: 0 0 auto;
          }
          h1, h2, h3, p { margin: 0; }
          h1 { font-size: 22px; font-weight: 900; letter-spacing: 0; }
          h2 {
            font-size: 24px;
            font-weight: 900;
            color: ${template.accentColor};
            text-align: right;
            letter-spacing: 0;
          }
          .document-side { text-align: right; }
          .company-side p,
          .muted,
          small {
            color: #64748b;
            display: block;
            margin-top: 3px;
          }
          .doc-number {
            margin-top: 6px;
            font-family: "Courier New", monospace;
            font-weight: 800;
          }
          .status {
            display: inline-block;
            margin-top: 8px;
            padding: 4px 10px;
            border-radius: 999px;
            background: #f1f5f9;
            color: #334155;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
          }
          .section-title {
            margin-bottom: 8px;
            color: ${template.accentColor};
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
            letter-spacing: 1px;
          }
          .meta-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            border: 1px solid #e2e8f0;
          }
          .meta-cell {
            padding: 10px 12px;
            border-right: 1px solid #e2e8f0;
            border-bottom: 1px solid #e2e8f0;
            min-height: 56px;
          }
          .meta-cell span,
          .party-box span {
            display: block;
            color: #64748b;
            font-size: 9px;
            font-weight: 900;
            text-transform: uppercase;
            margin-bottom: 4px;
          }
          .meta-cell strong,
          .party-box strong {
            font-weight: 900;
            word-break: break-word;
          }
          .party-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 12px;
          }
          .party-box {
            border: 1px solid #e2e8f0;
            padding: 12px;
            min-height: 64px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            border: 1px solid #e2e8f0;
          }
          th {
            background: #f8fafc;
            color: #475569;
            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: .4px;
            text-align: left;
          }
          th, td {
            padding: 9px 10px;
            border-bottom: 1px solid #e2e8f0;
            vertical-align: top;
          }
          .right { text-align: right; }
          .totals-section {
            display: flex;
            justify-content: flex-end;
          }
          .totals-box {
            width: min(360px, 100%);
            border: 1px solid #e2e8f0;
          }
          .total-row,
          .report-row {
            display: flex;
            justify-content: space-between;
            gap: 18px;
            padding: 8px 10px;
            border-bottom: 1px solid #e2e8f0;
          }
          .total-row.emphasis,
          .report-row.emphasis {
            background: #f8fafc;
            font-size: 1.08em;
            font-weight: 900;
            color: ${template.accentColor};
          }
          .negative strong { color: #dc2626; }
          .notes,
          .custom-section {
            min-height: 48px;
            border: 1px solid #e2e8f0;
            padding: 12px;
            color: #334155;
            white-space: pre-line;
          }
          .signature-grid {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 20px;
            margin-top: 34px;
          }
          .signature-grid div {
            border-top: 1px solid #94a3b8;
            padding-top: 8px;
            color: #64748b;
            font-size: 10px;
            font-weight: 900;
            text-transform: uppercase;
          }
          .report-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 14px;
          }
          .report-group {
            border: 1px solid #e2e8f0;
            break-inside: avoid;
          }
          .report-group h3 {
            padding: 10px;
            background: #f8fafc;
            border-bottom: 1px solid #e2e8f0;
            font-size: 12px;
            font-weight: 900;
          }
          footer {
            margin-top: 26px;
            padding-top: 10px;
            border-top: 1px solid #e2e8f0;
            color: #64748b;
            font-size: 10px;
            text-align: center;
          }
          @media print {
            .print-page { min-height: auto; }
          }
        </style>
      </head>
      <body>
        <div class="print-page">
          ${template.watermark ? `<div class="watermark">${escapeHtml(template.watermark)}</div>` : ""}
          ${body}
        </div>
      </body>
    </html>`;
}

function renderPrintableDocumentPackageHtml(
  documents: PrintableDocumentData[],
  settings: PrintSettings,
  printOptions: Partial<PrintOptions> = {},
) {
  const first = documents[0];
  if (!first) return "";
  const options = { ...DEFAULT_PRINT_OPTIONS, ...printOptions };
  const templates = mergeDocumentTemplates(settings.document_templates);
  const template = {
    ...templates[first.type],
    accentColor:
      templates[first.type].accentColor || settings.accent_color || "#2563eb",
  };
  const family =
    template.fontFamily === "Inter"
      ? "Inter, Arial, sans-serif"
      : template.fontFamily;
  const pages = documents
    .map((document) => {
      const documentTemplate = {
        ...templates[document.type],
        accentColor:
          templates[document.type].accentColor ||
          settings.accent_color ||
          "#2563eb",
      };
      const body = documentTemplate.sections
        .map((section) =>
          renderSection(section, document, settings, documentTemplate, options),
        )
        .join("");
      return `
        <div class="print-page page-break">
          ${documentTemplate.watermark ? `<div class="watermark">${escapeHtml(documentTemplate.watermark)}</div>` : ""}
          ${body}
        </div>
      `;
    })
    .join("");

  return `<!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(first.title)}</title>
        <style>
          @page {
            size: ${template.paperSize} ${template.orientation};
            margin: ${template.marginMm}mm;
          }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            color: #0f172a;
            font-family: ${family};
            font-size: ${template.fontSize}px;
            background: #fff;
          }
          .print-page { position: relative; min-height: 100vh; }
          .page-break { break-after: page; page-break-after: always; }
          .page-break:last-child { break-after: auto; page-break-after: auto; }
          .watermark {
            position: fixed;
            top: 42%;
            left: 50%;
            transform: translate(-50%, -50%) rotate(-24deg);
            font-size: 72px;
            font-weight: 900;
            color: rgba(15, 23, 42, .055);
            letter-spacing: 8px;
            text-transform: uppercase;
            pointer-events: none;
            white-space: nowrap;
          }
          section { margin-bottom: 18px; break-inside: avoid; }
          .header {
            display: flex;
            justify-content: space-between;
            gap: 28px;
            border-bottom: 3px solid ${template.accentColor};
            padding-bottom: 18px;
          }
          .header.boxed {
            border: 1px solid #dbe3ef;
            border-top: 6px solid ${template.accentColor};
            padding: 18px;
          }
          .header.compact { align-items: center; padding-bottom: 10px; }
          .company-side { display: flex; gap: 14px; align-items: flex-start; min-width: 0; }
          .logo-box {
            width: 52px; height: 52px; border-radius: 10px;
            background: ${template.accentColor}; color: #fff;
            display: flex; align-items: center; justify-content: center;
            font-size: 24px; font-weight: 900; flex: 0 0 auto;
          }
          h1, h2, h3, p { margin: 0; }
          h1 { font-size: 22px; font-weight: 900; letter-spacing: 0; }
          h2 { font-size: 24px; font-weight: 900; color: ${template.accentColor}; text-align: right; letter-spacing: 0; }
          .document-side { text-align: right; }
          .company-side p, .muted, small { color: #64748b; display: block; margin-top: 3px; }
          .doc-number { margin-top: 6px; font-family: "Courier New", monospace; font-weight: 800; }
          .status {
            display: inline-block; margin-top: 8px; padding: 4px 10px;
            border-radius: 999px; background: #f1f5f9; color: #334155;
            font-size: 10px; font-weight: 900; text-transform: uppercase;
          }
          .section-title {
            margin-bottom: 8px; color: ${template.accentColor}; font-size: 10px;
            font-weight: 900; text-transform: uppercase; letter-spacing: 1px;
          }
          .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #e2e8f0; }
          .meta-cell { padding: 10px 12px; border-right: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; min-height: 56px; }
          .meta-cell span, .party-box span { display: block; color: #64748b; font-size: 9px; font-weight: 900; text-transform: uppercase; margin-bottom: 4px; }
          .meta-cell strong, .party-box strong { font-weight: 900; word-break: break-word; }
          .party-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
          .party-box { border: 1px solid #e2e8f0; padding: 12px; min-height: 64px; }
          table { width: 100%; border-collapse: collapse; border: 1px solid #e2e8f0; }
          th { background: #f8fafc; color: #475569; font-size: 10px; text-transform: uppercase; letter-spacing: .4px; text-align: left; }
          th, td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
          .right { text-align: right; }
          .totals-section { display: flex; justify-content: flex-end; }
          .totals-box { width: min(360px, 100%); border: 1px solid #e2e8f0; }
          .total-row, .report-row { display: flex; justify-content: space-between; gap: 18px; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
          .total-row.emphasis, .report-row.emphasis { background: #f8fafc; font-size: 1.08em; font-weight: 900; color: ${template.accentColor}; }
          .negative strong { color: #dc2626; }
          .notes, .custom-section { min-height: 48px; border: 1px solid #e2e8f0; padding: 12px; color: #334155; white-space: pre-line; }
          .signature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 34px; }
          .signature-grid div { border-top: 1px solid #94a3b8; padding-top: 8px; color: #64748b; font-size: 10px; font-weight: 900; text-transform: uppercase; }
          .report-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
          .report-group { border: 1px solid #e2e8f0; break-inside: avoid; }
          .report-group h3 { padding: 10px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; font-size: 12px; font-weight: 900; }
          footer { margin-top: 26px; padding-top: 10px; border-top: 1px solid #e2e8f0; color: #64748b; font-size: 10px; text-align: center; }
          @media print { .print-page { min-height: auto; } }
        </style>
      </head>
      <body>${pages}</body>
    </html>`;
}

export function printDocument(
  type: PrintableDocumentType,
  document: PrintableDocumentData,
  settings: PrintSettings,
) {
  void (async () => {
    const options = await requestPrintOptions(document);
    if (!options) return;

    let html = "";
    if (options.printLinkedDocuments && document.linkedDocuments?.length) {
      const linked = document.linkedDocuments.filter((linkedDocument) =>
        documentMatchesDateRange(linkedDocument, options),
      );
      if (!linked.length) {
        window.alert("No linked documents match the selected date range.");
        return;
      }
      html = renderPrintableDocumentPackageHtml(linked, settings, options);
    } else {
      if (!documentMatchesDateRange(document, options)) {
        window.alert("This document is outside the selected date range.");
        return;
      }
      html = renderPrintableDocumentHtml(type, document, settings, options);
    }

    const popup = window.open("", "_blank", "width=980,height=1000");
    if (!popup) {
      window.alert("Allow popups to print this document.");
      return;
    }
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    window.setTimeout(() => popup.print(), 250);
  })();
}

export function cashSaleToPrintable(sale: any): PrintableDocumentData {
  const items = Array.isArray(sale.items) ? sale.items : [];
  const netTotal = Number(sale.net_total ?? sale.final_total ?? 0);
  const rows: PrintableSummaryRow[] = [
    { label: "Subtotal", value: money(sale.subtotal ?? sale.total_amount ?? sale.final_total) },
  ];
  if (Number(sale.discount_amount || 0) > 0)
    rows.push({ label: "Discount", value: `-${money(sale.discount_amount)}`, negative: true });
  if (Number(sale.delivery_fee || 0) > 0)
    rows.push({ label: "Delivery", value: money(sale.delivery_fee) });
  if (Number(sale.tax_amount || 0) > 0)
    rows.push({ label: "Tax", value: money(sale.tax_amount) });
  if (Number(sale.returned_amount || 0) > 0)
    rows.push({ label: "Returned", value: `-${money(sale.returned_amount)}`, negative: true });
  rows.push({ label: "Total", value: money(netTotal), emphasis: true });

  return {
    type: "cash_sale_invoice",
    title: "Cash Sales Invoice",
    number: sale.serial_no,
    status: sale.status || "paid",
    date: sale.sale_date?.slice?.(0, 10) || "",
    partyLabel: "Customer",
    partyName: sale.customer_name || "Cash Customer",
    departmentName: sale.department_name || "",
    meta: [
      sale.payment_method_name || sale.payment_method
        ? {
            label: "Payment Method",
            value: sale.payment_method_name || sale.payment_method,
          }
        : null,
      sale.payment_reference
        ? { label: "Payment Ref", value: sale.payment_reference }
        : null,
      sale.cashier_approved_by_name
        ? { label: "Approved By", value: sale.cashier_approved_by_name }
        : null,
    ].filter(Boolean) as PrintableMetaRow[],
    items: items.map((item: any) => ({
      description: item.part_name,
      partNumber: item.part_number || item.part_id,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      amount: item.subtotal ?? Number(item.quantity || 0) * Number(item.unit_price || 0),
      narration:
        Number(item.returned_quantity || 0) > 0
          ? `Returned: ${item.returned_quantity}`
          : "",
    })),
    summaryRows: rows,
  };
}

export function creditInvoiceToPrintable(invoice: any): PrintableDocumentData {
  const rows: PrintableSummaryRow[] = [
    { label: "Subtotal", value: money(invoice.subtotal ?? invoice.total_amount) },
  ];
  if (Number(invoice.discount_amount || 0) > 0)
    rows.push({ label: "Discount", value: `-${money(invoice.discount_amount)}`, negative: true });
  if (Number(invoice.tax_amount || 0) > 0)
    rows.push({ label: "Tax", value: money(invoice.tax_amount) });
  rows.push({ label: "Invoice Total", value: money(invoice.total_amount) });
  if (Number(invoice.returned_amount || 0) > 0)
    rows.push({ label: "Returned", value: `-${money(invoice.returned_amount)}`, negative: true });
  if (Number(invoice.amount_paid || 0) > 0)
    rows.push({ label: "Amount Paid", value: `-${money(invoice.amount_paid)}` });
  rows.push({ label: "Balance Due", value: money(invoice.balance_due), emphasis: true });

  return {
    type: "credit_sale_invoice",
    title: "Credit Sale Invoice",
    number: invoice.serial_no,
    status: invoice.status,
    date: invoice.invoice_date?.slice?.(0, 10) || "",
    dueDate: invoice.due_date?.slice?.(0, 10) || "",
    partyLabel: "Customer",
    partyName: invoice.customer_name,
    departmentName: invoice.department_name || "",
    items: (invoice.items || []).map((item: any) => ({
      description: item.part_name,
      partNumber: item.part_number || item.part_id,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      amount: item.subtotal,
      narration:
        Number(item.returned_quantity || 0) > 0
          ? `Returned: ${item.returned_quantity}`
          : "",
    })),
    summaryRows: rows,
    notes: invoice.notes || "",
  };
}

export function purchaseOrderToPrintable(order: any): PrintableDocumentData {
  return {
    type: "purchase_order",
    title: "Purchase Order",
    number: order.po_number || order.purchase_number,
    status: order.status || order.payment_status || "",
    date: order.created_at?.slice?.(0, 10) || "",
    dueDate: order.expected_date?.slice?.(0, 10) || "",
    partyLabel: "Supplier",
    partyName: order.supplier,
    secondaryPartyLabel: "Target Location",
    secondaryPartyName: order.target_location || order.location_name || "",
    meta: [
      order.created_by ? { label: "Created By", value: order.created_by } : null,
      order.received_items !== undefined
        ? {
            label: "Received Items",
            value: `${order.received_items}/${order.total_items}`,
          }
        : null,
    ].filter(Boolean) as PrintableMetaRow[],
    items: order.items?.length
        ? order.items.map((item: any) => ({
          description: item.part_name,
          partNumber: item.part_number || item.part_id,
          quantity: item.quantity,
          unitPrice: item.unit_cost,
          amount: item.subtotal,
        }))
      : [
          {
            description: "Ordered items",
            quantity: order.total_items ?? order.item_count ?? "",
            note: order.notes || "",
          },
        ],
    summaryRows:
      order.total_amount !== undefined
        ? [
            { label: "Total", value: money(order.total_amount), emphasis: true },
            { label: "Paid", value: money(order.amount_paid || 0) },
          ]
        : [
            {
              label: "Total Items Ordered",
              value: String(order.total_items ?? order.item_count ?? 0),
              emphasis: true,
            },
          ],
    notes: order.notes || "",
  };
}

export function printCashSaleInvoice(sale: any, settings: PrintSettings) {
  printDocument("cash_sale_invoice", cashSaleToPrintable(sale), settings);
}

export function printCreditSaleInvoice(invoice: any, settings: PrintSettings) {
  printDocument("credit_sale_invoice", creditInvoiceToPrintable(invoice), settings);
}

export function printPurchaseOrder(order: any, settings: PrintSettings) {
  printDocument("purchase_order", purchaseOrderToPrintable(order), settings);
}

export function printReport(data: Omit<PrintableDocumentData, "type">, settings: PrintSettings) {
  printDocument("report", { ...data, type: "report" }, settings);
}
