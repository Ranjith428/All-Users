import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import JSZip from 'jszip';
import { ReportService } from '../../services/report.service';
import { CourseReportDto } from '../report.model';

/* -------------------------------------------------------
   Course Report Models
------------------------------------------------------- */
type FilterField = 'category' | 'enrollments' | 'completionRate' | 'completedLearners' | 'learnersNotStarted';
type ExportFormat = 'excel' | 'csv';

interface CourseReportRow {
  id: number;
  courseTitle: string;
  courseCode: string;
  category: string;
  enrollments: number;
  completionRate: number;
  learners: number;
  completedLearners: number;
  learnersInProgress: number;
  learnersNotStarted: number;
  avgUserProgress: number;
  totalTimeSpent: string;
  certificatesIssued: number;
}

/* -------------------------------------------------------
   Component
------------------------------------------------------- */
@Component({
  selector: 'app-course-report',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './course-report.html',
  styleUrl: './course-report.css',
})
export class CourseReport implements OnInit {
  private readonly reportService = inject(ReportService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly networkErrorMessage =
    'Unable to load the Course Report. Please check your internet connection and try again.';

  /* -------------------------------------------------------
     State
  ------------------------------------------------------- */
  readonly rows = signal<CourseReportRow[]>([]);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly searchText = signal('');
  readonly filterDropdownOpen = signal(false);
  readonly exportDropdownOpen = signal(false);
  readonly selectedFilterField = signal<FilterField | ''>('');
  readonly selectedFilterValue = signal('');

  /* -------------------------------------------------------
     Filter options
  ------------------------------------------------------- */
  readonly filterOptions: { label: string; value: FilterField }[] = [
    { label: 'Category', value: 'category' },
    { label: 'Enrollments', value: 'enrollments' },
    { label: 'Completion Rate', value: 'completionRate' },
    { label: 'Completed Learners', value: 'completedLearners' },
    { label: 'Learners Not Started', value: 'learnersNotStarted' },
  ];

  /* -------------------------------------------------------
     Computed values
  ------------------------------------------------------- */
  readonly selectedFilterLabel = computed(() => {
    const field = this.selectedFilterField();
    return this.filterOptions.find(option => option.value === field)?.label ?? '';
  });

  readonly filterValues = computed<string[]>(() => {
    const field = this.selectedFilterField();
    if (!field) {
      return [];
    }
    const values = this.rows().map(row => String(row[field]));
    return [...new Set(values)].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
    );
  });

  readonly filteredRows = computed(() => {
    const search = this.searchText().trim().toLowerCase();
    const filterField = this.selectedFilterField();
    const filterValue = this.selectedFilterValue();

    return this.rows().filter(row => {
      // Search across course title, code and category.
      const matchesSearch =
        !search ||
        row.courseTitle.toLowerCase().includes(search) ||
        row.courseCode.toLowerCase().includes(search) ||
        row.category.toLowerCase().includes(search);

      if (!matchesSearch) {
        return false;
      }
      // No filter selected.
      if (!filterField || !filterValue) {
        return true;
      }
      // Selected filter.
      return String(row[filterField]) === filterValue;
    });
  });

  /* -------------------------------------------------------
     Lifecycle
  ------------------------------------------------------- */
  ngOnInit(): void {
    this.watchNetworkStatus();
    this.loadCourseReports();
  }

  /* -------------------------------------------------------
     Network status (shows error immediately when internet goes off)
  ------------------------------------------------------- */
  private watchNetworkStatus(): void {
    const onOffline = () => {
      this.exportDropdownOpen.set(false);
      this.errorMessage.set(this.networkErrorMessage);
    };
    const onOnline = () => {
      // Remove only the network error; keep any other error message.
      if (this.errorMessage() === this.networkErrorMessage) {
        this.errorMessage.set(null);
      }
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    });

    // Already offline when the page opens.
    if (!navigator.onLine) {
      onOffline();
    }
  }

  /* -------------------------------------------------------
     Load Course Reports
  ------------------------------------------------------- */
  loadCourseReports(): void {
    if (this.loading()) {
      return;
    }
    if (!navigator.onLine) {
      this.errorMessage.set(this.networkErrorMessage);
      return;
    }
    this.loading.set(true);
    this.errorMessage.set(null);

    // ONE request - the server counts enrollments / completions / certificates / study time per course.
    this.reportService.getCourseReport().subscribe({
      next: (reports: CourseReportDto[]) => {
        this.rows.set(reports.map(report => this.toRow(report)));
        this.loading.set(false);
      },
      error: (error: unknown) => this.handleLoadError(error),
    });
  }

  private toRow(report: CourseReportDto): CourseReportRow {
    return {
      id: report.id,
      courseTitle: report.courseTitle,
      courseCode: report.courseCode,
      category: report.category,
      enrollments: report.enrollments,
      completionRate: report.completionRate,
      learners: report.learners,
      completedLearners: report.completedLearners,
      learnersInProgress: report.learnersInProgress,
      learnersNotStarted: report.learnersNotStarted,
      avgUserProgress: report.avgUserProgress,
      totalTimeSpent: report.totalTimeSpent,
      certificatesIssued: report.certificatesIssued,
    };
  }

  /* -------------------------------------------------------
     Error Handling
  ------------------------------------------------------- */
  private handleLoadError(error: unknown): void {
    this.loading.set(false);
    const httpError = error as HttpErrorResponse;

    if (httpError?.status === 0 || !navigator.onLine) {
      this.errorMessage.set(this.networkErrorMessage);
      return;
    }
    if (httpError?.status === 401) {
      this.errorMessage.set('Your session has expired. Please log in again.');
      // Existing auth interceptor handles session cleanup
      // and navigation to the login page.
      return;
    }
    if (httpError?.status === 403) {
      this.errorMessage.set('You do not have permission to view this report.');
      return;
    }
    if (httpError?.status >= 500) {
      this.errorMessage.set('Something went wrong. Please try again later.');
      return;
    }
    this.errorMessage.set('Unable to load the Course Report. Please try again.');
  }

  /* -------------------------------------------------------
     Search
  ------------------------------------------------------- */
  onSearchChange(value: string): void {
    this.searchText.set(value.slice(0, 100));
  }

  /* -------------------------------------------------------
     Filter Dropdown
  ------------------------------------------------------- */
  toggleFilterDropdown(): void {
    this.filterDropdownOpen.update(value => !value);
    this.exportDropdownOpen.set(false);
  }

  onFilterFieldChange(value: string): void {
    this.selectedFilterField.set(value as FilterField | '');
    this.selectedFilterValue.set('');
  }

  applyFilter(): void {
    this.filterDropdownOpen.set(false);
  }

  clearFilter(): void {
    this.selectedFilterField.set('');
    this.selectedFilterValue.set('');
    this.filterDropdownOpen.set(false);
  }

  /* -------------------------------------------------------
     Export Dropdown
  ------------------------------------------------------- */
  toggleExportDropdown(): void {
    // Export is not allowed while an error message is showing.
    if (this.errorMessage()) {
      this.exportDropdownOpen.set(false);
      return;
    }
    this.exportDropdownOpen.update(value => !value);
    this.filterDropdownOpen.set(false);
  }

  /* -------------------------------------------------------
     Export Report
  ------------------------------------------------------- */
  async exportReport(format: ExportFormat): Promise<void> {
    // Export is not allowed while an error message is showing.
    if (this.errorMessage()) {
      this.exportDropdownOpen.set(false);
      return;
    }
    if (this.loading() || this.filteredRows().length === 0) {
      return;
    }
    this.exportDropdownOpen.set(false);
    try {
      // Uses the already-loaded rows. No API request.
      const reportRows = [...this.filteredRows()];
      if (format === 'csv') {
        this.exportCsv(reportRows);
      } else {
        await this.exportExcel(reportRows);
      }
    } catch (error) {
      console.error('Course Report export failed', error);
      this.errorMessage.set('Unable to export the Course Report. Please try again.');
    }
  }

  /* -------------------------------------------------------
     Export helpers (shared by CSV and Excel)
  ------------------------------------------------------- */
  private readonly exportHeaders = [
    'Course',
    'Course Code',
    'Category',
    'Enrollments',
    'Completion Rate',
    'Learners',
    'Completed Learners',
    'Learners in Progress',
    'Learners Not Started',
    'Avg. User Progress',
    'Total Time Spent',
    'Certificates Issued',
  ];

  private getExportValues(row: CourseReportRow): (string | number)[] {
    return [
      row.courseTitle,
      row.courseCode,
      row.category,
      row.enrollments,
      `${row.completionRate}%`,
      row.learners,
      row.completedLearners,
      row.learnersInProgress,
      row.learnersNotStarted,
      `${row.avgUserProgress}%`,
      row.totalTimeSpent,
      row.certificatesIssued,
    ];
  }

  /* -------------------------------------------------------
     CSV Export
  ------------------------------------------------------- */
  private exportCsv(data: CourseReportRow[]): void {
    const csvRows = [this.exportHeaders, ...data.map(row => this.getExportValues(row))];

    const csvContent = csvRows
      .map(row => row.map(value => this.escapeCsv(value)).join(','))
      .join('\r\n');

    const blob = new Blob(['\uFEFF', csvContent], { type: 'text/csv;charset=utf-8;' });
    this.downloadFile(blob, 'course-report.csv');
  }

  private escapeCsv(value: string | number): string {
    const text = String(value ?? '');
    return `"${text.replace(/"/g, '""')}"`;
  }

  /* -------------------------------------------------------
     Excel Export
  ------------------------------------------------------- */
  private async exportExcel(data: CourseReportRow[]): Promise<void> {
    const escapeXml = (value: string | number): string =>
      String(value ?? '')
        // remove characters that are illegal in XML 1.0
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const tableRows = [this.exportHeaders, ...data.map(row => this.getExportValues(row))];

    const columnName = (index: number): string => {
      let name = '';
      for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
        name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
      }
      return name;
    };
    const worksheetRows = tableRows.map((row, rowIndex) => {
      const cells = row.map((value, columnIndex) => {
        const ref = `${columnName(columnIndex)}${rowIndex + 1}`;
        if (typeof value === 'number') {
          return Number.isFinite(value) ? `<c r="${ref}"><v>${value}</v></c>` : `<c r="${ref}"/>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
      }).join('');
      return `<row r="${rowIndex + 1}">${cells}</row>`;
    }).join('');

    const zip = new JSZip();
    zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Course Report" sheetId="1" r:id="rId1"/></sheets></workbook>`);
    zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`);
    zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${worksheetRows}</sheetData></worksheet>`);

    const blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      compression: 'DEFLATE',
    });
    this.downloadFile(blob, 'course-report.xlsx');
  }

  /* -------------------------------------------------------
     Download Helper
  ------------------------------------------------------- */
  private downloadFile(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* -------------------------------------------------------
     Print Report
  ------------------------------------------------------- */
  printReport(): void {
    // Print is not allowed while an error message is showing.
    if (this.errorMessage()) {
      return;
    }
    if (this.loading() || this.filteredRows().length === 0) {
      return;
    }
    try {
      const headers = [
        'Course',
        'Course Code',
        'Category',
        'Enrollments',
        'Completion Rate',
        'Completed Learners',
        'Learners Not Started',
        'Total Time Spent',
        'Certificates Issued',
      ];

      const escapeHtml = (value: string | number): string =>
        String(value ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');

      const tableHead = headers.map(header => `<th>${escapeHtml(header)}</th>`).join('');

      const tableBody = this.filteredRows()
        .map(
          row => `
        <tr>
          <td>${escapeHtml(row.courseTitle)}</td>
          <td>${escapeHtml(row.courseCode)}</td>
          <td>${escapeHtml(row.category)}</td>
          <td>${row.enrollments}</td>
          <td>${row.completionRate}%</td>
          <td>${row.completedLearners}</td>
          <td>${row.learnersNotStarted}</td>
          <td>${escapeHtml(row.totalTimeSpent)}</td>
          <td>${escapeHtml(row.certificatesIssued)}</td>
        </tr>
      `,
        )
        .join('');

      const printHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>Course Report</title>
          <meta charset="UTF-8">
          <style>
            body { font-family: Arial, sans-serif; padding: 25px; color: #333; }
            h2 { margin-bottom: 20px; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th, td { border: 1px solid #ddd; padding: 10px 7px; text-align: left; }
            th { background: #f0f0f0; font-weight: bold; }
            tr:nth-child(even) { background: #fafafa; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <h2>Course Report</h2>
          <table>
            <thead><tr>${tableHead}</tr></thead>
            <tbody>${tableBody}</tbody>
          </table>
        </body>
        </html>`;

      // Hidden iframe: no popup blocker, no download, works offline.
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      document.body.appendChild(iframe);

      const frameWindow = iframe.contentWindow;
      const frameDocument = iframe.contentDocument ?? frameWindow?.document;
      if (!frameWindow || !frameDocument) {
        iframe.remove();
        this.errorMessage.set('Unable to print the Course Report. Please try again.');
        return;
      }

      const removeFrame = () => setTimeout(() => iframe.remove(), 500);
      frameWindow.addEventListener('afterprint', removeFrame, { once: true });
      setTimeout(() => iframe.remove(), 60000); // safety cleanup

      frameDocument.open();
      frameDocument.write(printHtml);
      frameDocument.close();

      setTimeout(() => {
        frameWindow.focus();
        frameWindow.print();
      }, 250);
    } catch {
      this.errorMessage.set('Unable to print the Course Report. Please try again.');
    }
  }
}