import ExcelJS from 'exceljs';
import type { FormFieldDef, FormSchemaJson } from '../../db/schema.ts';

export interface ExcelValidationError {
  rowNumber: number;
  columnName: string;
  errorDescription: string;
  suggestedCorrection: string;
}

export interface ExcelParseResult {
  valid: boolean;
  totalRows: number;
  validRows: number;
  errors: ExcelValidationError[];
  schemaJson: FormSchemaJson;
  sections: string[];
}

export const EXCEL_FIELD_TYPE_REFERENCE: Array<{
  excelLabel: string;
  internalType: FormFieldDef['type'];
  aliases: string[];
  requiresOptions: boolean;
  exampleOptions: string;
  exampleValidation: string;
  description: string;
}> = [
  {
    excelLabel: 'Short Text',
    internalType: 'text',
    aliases: ['short text', 'text', 'string', 'single line'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'minLength=3;maxLength=100',
    description: 'Single-line text input (names, village, beneficiary code)',
  },
  {
    excelLabel: 'Long Text',
    internalType: 'textarea',
    aliases: ['long text', 'textarea', 'paragraph', 'multiline', 'notes'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'maxLength=1000',
    description: 'Multi-line narrative or field remarks',
  },
  {
    excelLabel: 'Number',
    internalType: 'number',
    aliases: ['number', 'integer', 'numeric', 'int', 'whole number'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'integer',
    description: 'Whole number input with optional Min/Max bounds',
  },
  {
    excelLabel: 'Decimal',
    internalType: 'decimal',
    aliases: ['decimal', 'float', 'double'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'decimal=2',
    description: 'Decimal numeric input (e.g., land acres 2.75, yield 4.5)',
  },
  {
    excelLabel: 'Date',
    internalType: 'date',
    aliases: ['date', 'date picker'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'pastOrToday',
    description: 'Calendar date selector (YYYY-MM-DD)',
  },
  {
    excelLabel: 'Time',
    internalType: 'time',
    aliases: ['time', 'time picker'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Time of day selector (HH:MM)',
  },
  {
    excelLabel: 'Email',
    internalType: 'email',
    aliases: ['email', 'email address', 'e-mail'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'email',
    description: 'Email input with format validation',
  },
  {
    excelLabel: 'Mobile Number',
    internalType: 'mobile',
    aliases: ['mobile number', 'mobile', 'phone', 'phone number', 'tel'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'mobile_10_digits',
    description: 'Mobile phone number with numeric/international validation',
  },
  {
    excelLabel: 'Dropdown',
    internalType: 'select',
    aliases: ['dropdown', 'select', 'select_one', 'drop down', 'single select'],
    requiresOptions: true,
    exampleOptions: 'ST | SC | OBC | General | Minority',
    exampleValidation: '',
    description: 'Single-choice dropdown list (pipe | or comma separated options)',
  },
  {
    excelLabel: 'Multiple Choice',
    internalType: 'multiselect',
    aliases: ['multiple choice', 'multiselect', 'multi select', 'select_multiple'],
    requiresOptions: true,
    exampleOptions: 'Agriculture | Livestock | SHG Enterprise | Skilled Wage',
    exampleValidation: '',
    description: 'Select one or more choices from checkboxes',
  },
  {
    excelLabel: 'Checkbox',
    internalType: 'checkbox',
    aliases: ['checkbox', 'check box', 'boolean', 'toggle'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Single confirmation checkbox (Checked / Unchecked)',
  },
  {
    excelLabel: 'Radio Button',
    internalType: 'radio',
    aliases: ['radio button', 'radio', 'single choice'],
    requiresOptions: true,
    exampleOptions: 'Female | Male | Other',
    exampleValidation: '',
    description: 'Visible tap-friendly single-choice buttons',
  },
  {
    excelLabel: 'Yes / No',
    internalType: 'yes_no',
    aliases: ['yes / no', 'yes/no', 'yes_no', 'yesno'],
    requiresOptions: false,
    exampleOptions: 'Yes | No',
    exampleValidation: '',
    description: 'Two-button Yes or No choice',
  },
  {
    excelLabel: 'Rating Scale',
    internalType: 'rating',
    aliases: ['rating scale', 'rating', 'likert', 'stars'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'min=1;max=5',
    description: 'Tap-friendly 1 to 5 rating scale',
  },
  {
    excelLabel: 'Percentage',
    internalType: 'percentage',
    aliases: ['percentage', 'percent', '%'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'min=0;max=100',
    description: 'Numeric percentage value (0 to 100%)',
  },
  {
    excelLabel: 'Currency',
    internalType: 'currency',
    aliases: ['currency', 'money', 'inr', 'amount'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'currency=INR',
    description: 'Currency amount input (INR ₹) with numeric validation',
  },
  {
    excelLabel: 'GPS Location',
    internalType: 'gps',
    aliases: ['gps location', 'gps', 'geopoint', 'location', 'coordinates'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Captures device latitude & longitude coordinates',
  },
  {
    excelLabel: 'Image Upload',
    internalType: 'photo',
    aliases: ['image upload', 'image', 'photo', 'camera', 'picture'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'maxMb=5',
    description: 'Camera capture or image upload (stored offline if needed)',
  },
  {
    excelLabel: 'Document Upload',
    internalType: 'document',
    aliases: ['document upload', 'document', 'file', 'file upload', 'pdf'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'pdf,jpg,png',
    description: 'Attach supporting PDF, Word, or scanned document',
  },
  {
    excelLabel: 'Signature',
    internalType: 'signature',
    aliases: ['signature', 'sign', 'signature pad'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Touch/mouse digital signature pad',
  },
  {
    excelLabel: 'Calculated Field',
    internalType: 'calculated',
    aliases: ['calculated field', 'calculated', 'calculate', 'formula'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: 'formula: farm_income + allied_income',
    description: 'Automatically computed numeric value from earlier question codes (put formula in Default Value or Validation Rule)',
  },
  {
    excelLabel: 'Section Heading',
    internalType: 'section_heading',
    aliases: ['section heading', 'section', 'heading', 'header'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Visual section divider / group header inside the form',
  },
  {
    excelLabel: 'Information Text',
    internalType: 'info_text',
    aliases: ['information text', 'info text', 'info', 'note', 'instructions'],
    requiresOptions: false,
    exampleOptions: '',
    exampleValidation: '',
    description: 'Read-only guidance banner shown to the enumerator',
  },
];

const REQUIRED_TEMPLATE_COLUMNS = [
  'Section Name',
  'Question Code',
  'Question',
  'Question Description',
  'Field Type',
  'Required',
  'Options',
  'Default Value',
  'Minimum Value',
  'Maximum Value',
  'Validation Rule',
  'Display Order',
  'Conditional Logic',
  'Data Category',
] as const;

const ALIAS_TO_TYPE = new Map<string, (typeof EXCEL_FIELD_TYPE_REFERENCE)[number]>();
for (const entry of EXCEL_FIELD_TYPE_REFERENCE) {
  ALIAS_TO_TYPE.set(entry.excelLabel.toLowerCase(), entry);
  ALIAS_TO_TYPE.set(entry.internalType.toLowerCase(), entry);
  for (const a of entry.aliases) {
    ALIAS_TO_TYPE.set(a.toLowerCase(), entry);
  }
}

/**
 * Generates the official SEVA MIS 3-worksheet Excel Form Template (.xlsx).
 */
export async function buildExcelFormTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SEVA MIS';
  wb.created = new Date();

  // Sheet 1: Form Template (with a complete realistic 14-question sample form)
  const ws = wb.addWorksheet('Form Template');
  ws.columns = [
    { header: 'Section Name', key: 'section', width: 24 },
    { header: 'Question Code', key: 'code', width: 22 },
    { header: 'Question', key: 'question', width: 38 },
    { header: 'Question Description', key: 'desc', width: 34 },
    { header: 'Field Type', key: 'type', width: 20 },
    { header: 'Required', key: 'required', width: 12 },
    { header: 'Options', key: 'options', width: 36 },
    { header: 'Default Value', key: 'defaultVal', width: 22 },
    { header: 'Minimum Value', key: 'min', width: 15 },
    { header: 'Maximum Value', key: 'max', width: 15 },
    { header: 'Validation Rule', key: 'validation', width: 28 },
    { header: 'Display Order', key: 'order', width: 14 },
    { header: 'Conditional Logic', key: 'logic', width: 30 },
    { header: 'Data Category', key: 'category', width: 20 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  headerRow.height = 26;

  const sampleRows = [
    {
      section: '1. Beneficiary Identification',
      code: 'intro_note',
      question: 'Obtain verbal or written consent before beginning the household interview.',
      desc: 'Read the confidentiality statement to the respondent.',
      type: 'Information Text',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 1,
      logic: '',
      category: 'Safeguarding',
    },
    {
      section: '1. Beneficiary Identification',
      code: 'beneficiary_code',
      question: 'Unique Beneficiary ID',
      desc: 'Format: BEN-YYYY-NNN',
      type: 'Short Text',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: 'minLength=4',
      order: 2,
      logic: '',
      category: 'Beneficiary',
    },
    {
      section: '1. Beneficiary Identification',
      code: 'beneficiary_name',
      question: 'Beneficiary Full Name',
      desc: 'Full name as per ID record',
      type: 'Short Text',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 3,
      logic: '',
      category: 'Beneficiary',
    },
    {
      section: '1. Beneficiary Identification',
      code: 'mobile_number',
      question: 'Registered Mobile Number',
      desc: '10-digit mobile number or +91 format',
      type: 'Mobile Number',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: 'mobile_10_digits',
      order: 4,
      logic: '',
      category: 'Beneficiary',
    },
    {
      section: '1. Beneficiary Identification',
      code: 'gender',
      question: 'Respondent Gender',
      desc: 'Select primary respondent gender',
      type: 'Radio Button',
      required: 'Yes',
      options: 'Female | Male | Other',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 5,
      logic: '',
      category: 'Demographics',
    },
    {
      section: '1. Beneficiary Identification',
      code: 'village',
      question: 'Village / Hamlet Name',
      desc: 'Enter official village name',
      type: 'Short Text',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 6,
      logic: '',
      category: 'Geography',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'sec_livelihood',
      question: 'Household Livelihood & Income Profile',
      desc: 'Record verified figures for the current reporting cycle.',
      type: 'Section Heading',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 7,
      logic: '',
      category: 'Livelihood',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'program_services',
      question: 'Program Services Received',
      desc: 'Select all interventions received by this household',
      type: 'Multiple Choice',
      required: 'Yes',
      options: 'Skill Training | SHG Credit Linkage | Sustainable Farming | Health & Nutrition | Education Support',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 8,
      logic: '',
      category: 'Livelihood',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'primary_income_inr',
      question: 'Annual Primary Livelihood Income (INR)',
      desc: 'Estimated net annual earnings from primary occupation',
      type: 'Currency',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: 0,
      max: 5000000,
      validation: 'currency=INR',
      order: 9,
      logic: '',
      category: 'Livelihood',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'allied_income_inr',
      question: 'Annual Allied / Secondary Income (INR)',
      desc: 'Earnings from livestock, enterprise, or wage support',
      type: 'Currency',
      required: 'No',
      options: '',
      defaultVal: '0',
      min: 0,
      max: 5000000,
      validation: 'currency=INR',
      order: 10,
      logic: '',
      category: 'Livelihood',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'total_household_income',
      question: 'Total Calculated Household Income (INR)',
      desc: 'Auto-calculated sum of primary and allied income',
      type: 'Calculated Field',
      required: 'No',
      options: '',
      defaultVal: 'primary_income_inr + allied_income_inr',
      min: '',
      max: '',
      validation: 'formula: primary_income_inr + allied_income_inr',
      order: 11,
      logic: '',
      category: 'Livelihood',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'shg_member',
      question: 'Is the respondent an active SHG / Community Group member?',
      desc: '',
      type: 'Yes / No',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 12,
      logic: '',
      category: 'Women Empowerment',
    },
    {
      section: '2. Livelihood & Program Outcomes',
      code: 'shg_group_name',
      question: 'SHG / Community Institution Name',
      desc: 'Displayed only when respondent answers Yes above',
      type: 'Short Text',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 13,
      logic: 'shg_member = Yes',
      category: 'Women Empowerment',
    },
    {
      section: '3. Verification & Consent',
      code: 'satisfaction_score',
      question: 'Program Satisfaction Rating (1-5)',
      desc: '1 = Very Unsatisfied, 5 = Very Satisfied',
      type: 'Rating Scale',
      required: 'Yes',
      options: '',
      defaultVal: '',
      min: 1,
      max: 5,
      validation: '',
      order: 14,
      logic: '',
      category: 'Feedback',
    },
    {
      section: '3. Verification & Consent',
      code: 'site_gps',
      question: 'Household / Site GPS Location',
      desc: 'Capture GPS coordinates on mobile device',
      type: 'GPS Location',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 15,
      logic: '',
      category: 'Verification',
    },
    {
      section: '3. Verification & Consent',
      code: 'visit_photo',
      question: 'Field Verification Photo',
      desc: 'Attach photo with beneficiary consent',
      type: 'Image Upload',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 16,
      logic: '',
      category: 'Verification',
    },
    {
      section: '3. Verification & Consent',
      code: 'respondent_signature',
      question: 'Respondent / Enumerator Signature',
      desc: 'Digital touch signature confirming accuracy',
      type: 'Signature',
      required: 'No',
      options: '',
      defaultVal: '',
      min: '',
      max: '',
      validation: '',
      order: 17,
      logic: '',
      category: 'Verification',
    },
  ];

  for (const r of sampleRows) {
    ws.addRow(r);
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  // Sheet 2: Field Type Reference
  const refWs = wb.addWorksheet('Field Type Reference');
  refWs.columns = [
    { header: 'Supported Field Type', key: 'excelLabel', width: 24 },
    { header: 'Internal Key', key: 'internalType', width: 18 },
    { header: 'Requires Options?', key: 'requiresOptions', width: 18 },
    { header: 'Example Options', key: 'exampleOptions', width: 38 },
    { header: 'Example Validation Rule', key: 'exampleValidation', width: 34 },
    { header: 'Description & Field Behavior', key: 'description', width: 48 },
  ];
  const refHeader = refWs.getRow(1);
  refHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  refHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  refHeader.height = 24;

  for (const item of EXCEL_FIELD_TYPE_REFERENCE) {
    refWs.addRow({
      excelLabel: item.excelLabel,
      internalType: item.internalType,
      requiresOptions: item.requiresOptions ? 'Yes (Required)' : 'No',
      exampleOptions: item.exampleOptions,
      exampleValidation: item.exampleValidation,
      description: item.description,
    });
  }
  refWs.views = [{ state: 'frozen', ySplit: 1 }];

  // Sheet 3: Instructions
  const instWs = wb.addWorksheet('Instructions');
  instWs.columns = [
    { header: 'Step / Topic', key: 'topic', width: 28 },
    { header: 'How to Fill the SEVA MIS Excel Form Template', key: 'detail', width: 92 },
  ];
  const instHeader = instWs.getRow(1);
  instHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  instHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
  instHeader.height = 24;

  const instructions = [
    ['1. Keep Sheet 1 Structure', 'Edit the "Form Template" worksheet directly. Do not rename the required column headers in Row 1. You may replace the sample rows (Rows 2-18) with your own survey questions.'],
    ['2. Question Code Rules', 'Every question must have a unique Question Code using lowercase letters, numbers, and underscores (e.g., village_name, annual_income_inr). Duplicate codes will be flagged during validation.'],
    ['3. Supported Field Types', 'Use any of the 23 Field Types listed in the "Field Type Reference" sheet (e.g., Short Text, Dropdown, Currency, Percentage, GPS Location, Image Upload, Signature, Calculated Field).'],
    ['4. Required Column', 'Enter "Yes" or "No" (blank defaults to No). Invalid values will be reported in the validation error sheet.'],
    ['5. Dropdown / Radio / Multi Options', 'For Dropdown, Radio Button, and Multiple Choice fields, provide at least 2 options separated by a pipe (|) or comma (,), e.g., "Option A | Option B | Option C".'],
    ['6. Minimum & Maximum Values', 'For Number, Decimal, Percentage, Currency, or Rating Scale fields, specify optional numeric Minimum and Maximum values. Minimum cannot exceed Maximum.'],
    ['7. Conditional Logic (Skip Logic)', 'Show a question conditionally using "question_code = Expected Value", e.g., "shg_member = Yes". The referenced question_code must exist in the form.'],
    ['8. Calculated Fields', 'For Calculated Field rows, put an arithmetic formula referencing earlier Question Codes in Default Value or Validation Rule, e.g., "primary_income_inr + allied_income_inr". Supported operators: + - * / ( ).'],
    ['9. Display Order', 'Enter positive whole numbers (1, 2, 3...) to control exact question sequence. Forms are automatically sorted by Display Order upon import.'],
    ['10. Preview & Publish Safety', 'Uploaded Excel files are strictly validated and never auto-published. After upload, review the live preview, add or edit questions manually in the Form Builder, then Save as Draft or Publish.'],
  ];
  for (const [topic, detail] of instructions) {
    const row = instWs.addRow({ topic, detail });
    row.alignment = { vertical: 'top', wrapText: true };
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText.map((part: { text?: string }) => part.text || '').join('').trim();
    }
    if ('text' in obj && typeof obj.text === 'string') return obj.text.trim();
    if ('result' in obj && obj.result !== undefined && obj.result !== null) return String(obj.result).trim();
  }
  return String(val).trim();
}

function validateRuleSyntax(rule: string): string | null {
  if (!rule) return null;
  // Allow formula:, regex:, or key=value semicolon-separated rules, or simple tokens like email, integer, pastOrToday, mobile_10_digits
  const trimmed = rule.trim();
  if (trimmed.toLowerCase().startsWith('regex:')) {
    const pattern = trimmed.slice(6).trim();
    if (!pattern) return 'Regex pattern after "regex:" cannot be empty.';
    try {
      new RegExp(pattern);
      return null;
    } catch {
      return 'Invalid regular expression syntax in Validation Rule.';
    }
  }
  if (trimmed.toLowerCase().startsWith('formula:')) {
    const expr = trimmed.slice(8).trim();
    if (!expr || !/^[a-zA-Z0-9_+\-*/().\s]+$/.test(expr)) {
      return 'Formula may only contain question codes, numbers, spaces, and + - * / ( ) operators.';
    }
    return null;
  }
  if (/^[a-zA-Z0-9_=.,;\-:\s/+*()]+$/.test(trimmed)) {
    return null;
  }
  return 'Validation Rule contains unsupported characters.';
}

/**
 * Parses and strictly validates an uploaded .xlsx Form Template buffer.
 * Never silently skips invalid rows — every row issue is collected with Row Number, Column Name, Error Description, and Suggested Correction.
 */
export async function parseAndValidateExcelForm(buffer: Buffer, fileName: string): Promise<ExcelParseResult> {
  const errors: ExcelValidationError[] = [];

  if (!fileName.toLowerCase().endsWith('.xlsx')) {
    return {
      valid: false,
      totalRows: 0,
      validRows: 0,
      errors: [
        {
          rowNumber: 1,
          columnName: 'File Format',
          errorDescription: `Unsupported file format "${fileName}". Only .xlsx Excel workbooks are supported.`,
          suggestedCorrection: 'Download the SEVA MIS Excel Form Template (.xlsx), fill it in Excel or Google Sheets, and save as .xlsx.',
        },
      ],
      schemaJson: { fields: [] },
      sections: [],
    };
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
  } catch {
    return {
      valid: false,
      totalRows: 0,
      validRows: 0,
      errors: [
        {
          rowNumber: 1,
          columnName: 'Workbook',
          errorDescription: 'Unable to open Excel workbook. The file may be corrupted or password-protected.',
          suggestedCorrection: 'Re-save the spreadsheet as an unencrypted .xlsx file and upload again.',
        },
      ],
      schemaJson: { fields: [] },
      sections: [],
    };
  }

  // Locate primary question worksheet (prefer "Form Template" or first sheet that is not Reference/Instructions)
  const ws =
    wb.worksheets.find((s) => s.name.toLowerCase().includes('form template')) ||
    wb.worksheets.find(
      (s) =>
        !s.name.toLowerCase().includes('reference') &&
        !s.name.toLowerCase().includes('instruction')
    ) ||
    wb.worksheets[0];

  if (!ws || ws.rowCount < 2) {
    return {
      valid: false,
      totalRows: 0,
      validRows: 0,
      errors: [
        {
          rowNumber: 1,
          columnName: 'Worksheet',
          errorDescription: 'No question rows found in the uploaded Excel worksheet.',
          suggestedCorrection: 'Add at least one question row below Row 1 in the "Form Template" sheet.',
        },
      ],
      schemaJson: { fields: [] },
      sections: [],
    };
  }

  // Map header columns case-insensitively
  const headerMap = new Map<string, number>();
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const h = cellToString(cell.value).toLowerCase().replace(/\s+/g, ' ').trim();
    if (h) headerMap.set(h, colNumber);
  });

  // Essential columns check
  const essentialCols = ['Question Code', 'Question', 'Field Type'];
  for (const reqCol of essentialCols) {
    if (!headerMap.has(reqCol.toLowerCase())) {
      errors.push({
        rowNumber: 1,
        columnName: reqCol,
        errorDescription: `Missing required header column "${reqCol}" in Row 1.`,
        suggestedCorrection: `Restore the "${reqCol}" column header using the official Download Excel Form Template.`,
      });
    }
  }

  if (errors.length > 0) {
    return {
      valid: false,
      totalRows: 0,
      validRows: 0,
      errors,
      schemaJson: { fields: [] },
      sections: [],
    };
  }

  const getCol = (row: ExcelJS.Row, colName: (typeof REQUIRED_TEMPLATE_COLUMNS)[number]): string => {
    const colIdx = headerMap.get(colName.toLowerCase());
    if (!colIdx) return '';
    return cellToString(row.getCell(colIdx).value);
  };

  const seenCodes = new Map<string, number>();
  const parsedWithOrder: Array<{ order: number; rowNum: number; field: FormFieldDef; rawLogic: string }> = [];
  let totalRows = 0;

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const section = getCol(row, 'Section Name');
    const rawCode = getCol(row, 'Question Code');
    const question = getCol(row, 'Question');
    const description = getCol(row, 'Question Description');
    const rawType = getCol(row, 'Field Type');
    const rawRequired = getCol(row, 'Required');
    const rawOptions = getCol(row, 'Options');
    const defaultValue = getCol(row, 'Default Value');
    const rawMin = getCol(row, 'Minimum Value');
    const rawMax = getCol(row, 'Maximum Value');
    const validationRule = getCol(row, 'Validation Rule');
    const rawOrder = getCol(row, 'Display Order');
    const conditionalLogic = getCol(row, 'Conditional Logic');
    const dataCategory = getCol(row, 'Data Category');

    // Skip completely empty trailing rows
    if (!section && !rawCode && !question && !rawType && !rawOptions) {
      continue;
    }

    totalRows += 1;
    let rowHasError = false;

    // 1. Question text required
    if (!question) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Question',
        errorDescription: 'Missing Question Text.',
        suggestedCorrection: 'Provide clear question text or heading label for this row.',
      });
    }

    // 2. Question Code required & unique
    const normalizedCode = rawCode.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '');
    if (!rawCode || !normalizedCode) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Question Code',
        errorDescription: 'Missing or invalid Question Code.',
        suggestedCorrection: `Enter a unique code using letters, numbers, and underscores (e.g., question_${r - 1}).`,
      });
    } else if (seenCodes.has(normalizedCode)) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Question Code',
        errorDescription: `Duplicate Question Code "${normalizedCode}" (already used in Row ${seenCodes.get(normalizedCode)}).`,
        suggestedCorrection: `Rename Question Code to a unique identifier such as "${normalizedCode}_${r - 1}".`,
      });
    } else {
      seenCodes.set(normalizedCode, r);
    }

    // 3. Field Type check against 23 supported types
    const typeEntry = ALIAS_TO_TYPE.get(rawType.toLowerCase());
    if (!rawType || !typeEntry) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Field Type',
        errorDescription: `Invalid Field Type "${rawType || '(blank)'}".`,
        suggestedCorrection: 'Use one of the 23 supported Field Types listed in the "Field Type Reference" worksheet (e.g., Short Text, Number, Dropdown, Currency, GPS Location).',
      });
    }

    // 4. Required value validation
    let isRequired = false;
    if (rawRequired) {
      const lowerReq = rawRequired.toLowerCase();
      if (['yes', 'y', 'true', '1'].includes(lowerReq)) {
        isRequired = true;
      } else if (['no', 'n', 'false', '0'].includes(lowerReq)) {
        isRequired = false;
      } else {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Required',
          errorDescription: `Invalid Required value "${rawRequired}".`,
          suggestedCorrection: 'Enter "Yes" or "No" (or leave blank for No).',
        });
      }
    }

    // 5. Options validation for Dropdown, Radio Button, Multiple Choice
    let options: string[] | undefined;
    if (rawOptions) {
      const sep = rawOptions.includes('|') ? '|' : ',';
      options = rawOptions
        .split(sep)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (typeEntry?.requiresOptions && (!options || options.length < 2)) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Options',
        errorDescription: `Missing options for "${typeEntry.excelLabel}" field.`,
        suggestedCorrection: 'Provide at least 2 options separated by "|" or "," (e.g., "Option A | Option B | Option C").',
      });
    }

    // 6. Min/Max validation
    let minVal: number | undefined;
    let maxVal: number | undefined;
    if (rawMin !== '') {
      const parsedMin = Number(rawMin);
      if (Number.isNaN(parsedMin)) {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Minimum Value',
          errorDescription: `Invalid numeric Minimum Value "${rawMin}".`,
          suggestedCorrection: 'Enter a valid number or leave blank.',
        });
      } else {
        minVal = parsedMin;
      }
    }
    if (rawMax !== '') {
      const parsedMax = Number(rawMax);
      if (Number.isNaN(parsedMax)) {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Maximum Value',
          errorDescription: `Invalid numeric Maximum Value "${rawMax}".`,
          suggestedCorrection: 'Enter a valid number or leave blank.',
        });
      } else {
        maxVal = parsedMax;
      }
    }
    if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Maximum Value',
        errorDescription: `Minimum Value (${minVal}) is greater than Maximum Value (${maxVal}).`,
        suggestedCorrection: 'Ensure Minimum Value is less than or equal to Maximum Value.',
      });
    }

    // 7. Display Order validation
    let displayOrder = totalRows;
    if (rawOrder !== '') {
      const parsedOrder = Number(rawOrder);
      if (!Number.isInteger(parsedOrder) || parsedOrder < 1) {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Display Order',
          errorDescription: `Incorrect Display Order "${rawOrder}".`,
          suggestedCorrection: `Enter a positive whole number such as ${totalRows}.`,
        });
      } else {
        displayOrder = parsedOrder;
      }
    }

    // 8. Validation Rule syntax check
    const ruleErr = validateRuleSyntax(validationRule);
    if (ruleErr) {
      rowHasError = true;
      errors.push({
        rowNumber: r,
        columnName: 'Validation Rule',
        errorDescription: ruleErr,
        suggestedCorrection: 'Use a clean rule like "minLength=3", "currency=INR", "regex:^[0-9]{10}$", or "formula: field_a + field_b".',
      });
    }

    // 9. Conditional logic syntax check (expects "field_code = Value")
    let showIf: { field: string; equals: string } | undefined;
    if (conditionalLogic) {
      const match = conditionalLogic.match(/^([a-zA-Z0-9_]+)\s*={1,2}\s*['"]?(.+?)['"]?$/);
      if (!match) {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Conditional Logic',
          errorDescription: `Invalid Conditional Logic expression "${conditionalLogic}".`,
          suggestedCorrection: 'Use format "question_code = Expected Value" (e.g., "shg_member = Yes").',
        });
      } else {
        showIf = { field: match[1].toLowerCase(), equals: match[2].trim() };
      }
    }

    // 10. Calculated field formula extraction
    let formula: string | undefined;
    if (typeEntry?.internalType === 'calculated') {
      const fromRule = validationRule.toLowerCase().startsWith('formula:')
        ? validationRule.slice(8).trim()
        : '';
      formula = fromRule || defaultValue || '';
      if (!formula) {
        rowHasError = true;
        errors.push({
          rowNumber: r,
          columnName: 'Validation Rule',
          errorDescription: 'Calculated Field is missing a formula.',
          suggestedCorrection: 'Provide a formula in Validation Rule or Default Value (e.g., "formula: primary_income_inr + allied_income_inr").',
        });
      }
    }

    if (!rowHasError && typeEntry) {
      parsedWithOrder.push({
        order: displayOrder,
        rowNum: r,
        rawLogic: conditionalLogic,
        field: {
          key: normalizedCode,
          label: question,
          type: typeEntry.internalType,
          section: section || 'General Information',
          description: description || undefined,
          required:
            typeEntry.internalType === 'section_heading' || typeEntry.internalType === 'info_text'
              ? false
              : isRequired,
          options,
          defaultValue: defaultValue || undefined,
          min: minVal ?? (typeEntry.internalType === 'percentage' ? 0 : typeEntry.internalType === 'rating' ? 1 : undefined),
          max: maxVal ?? (typeEntry.internalType === 'percentage' ? 100 : typeEntry.internalType === 'rating' ? 5 : undefined),
          validationRule: validationRule || undefined,
          displayOrder,
          dataCategory: dataCategory || undefined,
          formula,
          showIf,
        },
      });
    }
  }

  // Second pass: verify conditional logic references an existing question code
  for (const item of parsedWithOrder) {
    if (item.field.showIf && !seenCodes.has(item.field.showIf.field)) {
      errors.push({
        rowNumber: item.rowNum,
        columnName: 'Conditional Logic',
        errorDescription: `Referenced Question Code "${item.field.showIf.field}" does not exist in this sheet.`,
        suggestedCorrection: 'Ensure the Question Code in Conditional Logic matches a valid Question Code in Column B.',
      });
    }
  }

  if (totalRows === 0 && errors.length === 0) {
    errors.push({
      rowNumber: 2,
      columnName: 'Worksheet',
      errorDescription: 'The uploaded Excel file contains headers only and no questions.',
      suggestedCorrection: 'Add at least one question starting in Row 2.',
    });
  }

  // Sort valid fields by displayOrder then original row number
  parsedWithOrder.sort((a, b) => a.order - b.order || a.rowNum - b.rowNum);
  const fields = parsedWithOrder.map((p) => p.field);
  const sections = Array.from(new Set(fields.map((f) => f.section || 'General Information')));

  return {
    valid: errors.length === 0 && fields.length > 0,
    totalRows,
    validRows: fields.length,
    errors,
    schemaJson: { fields },
    sections,
  };
}

/**
 * Generates an Excel validation error report (.xlsx) for failed form uploads.
 */
export async function buildValidationErrorReportBuffer(
  fileName: string,
  errors: ExcelValidationError[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Validation Errors');
  ws.columns = [
    { header: 'Row Number', key: 'rowNumber', width: 14 },
    { header: 'Column Name', key: 'columnName', width: 22 },
    { header: 'Error Description', key: 'errorDescription', width: 48 },
    { header: 'Suggested Correction', key: 'suggestedCorrection', width: 52 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB91C1C' } };
  headerRow.height = 24;

  for (const err of errors) {
    const r = ws.addRow(err);
    r.alignment = { vertical: 'top', wrapText: true };
  }

  const metaWs = wb.addWorksheet('Summary');
  metaWs.columns = [
    { header: 'Field', key: 'k', width: 24 },
    { header: 'Value', key: 'v', width: 48 },
  ];
  metaWs.addRow({ k: 'Uploaded File', v: fileName });
  metaWs.addRow({ k: 'Total Errors Found', v: errors.length });
  metaWs.addRow({ k: 'Generated At', v: new Date().toISOString() });

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}
