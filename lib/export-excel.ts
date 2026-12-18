import * as XLSX from "xlsx";

export interface ExcelExportOptions {
  filename: string;
  sheetName?: string;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
  sheets?: Array<{
    sheetName: string;
    headers: string[];
    rows: (string | number | boolean | null | undefined)[][];
  }>;
}

/**
 * Exports data as a real .xlsx Excel file and triggers a browser download.
 */
export function exportToExcel({
  filename,
  sheetName = "Sheet1",
  headers,
  rows,
  sheets: additionalSheets = [],
}: ExcelExportOptions) {
  if (typeof window === "undefined") return;

  const workbook = XLSX.utils.book_new();
  const sheets = [{ sheetName, headers, rows }, ...additionalSheets];
  for (const sheet of sheets) {
    const sheetData = [sheet.headers, ...sheet.rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : cell)))];
    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    const colWidths = sheet.headers.map((header, colIndex) => {
      let maxLen = header.length;
      for (const row of sheet.rows) {
        const val = row[colIndex];
        if (val !== undefined && val !== null) {
          maxLen = Math.max(maxLen, String(val).length);
        }
      }
      return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
    });
    worksheet["!cols"] = colWidths;
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.sheetName.slice(0, 31));
  }

  const cleanFilename = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(workbook, cleanFilename);
}

