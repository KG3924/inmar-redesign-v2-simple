// Clean script block - all custom JS for the window data tool (hard refresh if you see raw code under footer)

// Configurable path to your fillable PDF. 
// Using the new LibreOffice-reworked version with standard AcroForm fields.
const PDF_FILLABLE_URL = "assets/pdfs/products/wipers/reworked data sheet_fillablev4.pdf";

let currentFilledPdfUrl = null;

function showMeasurementVisual(e) {
e.preventDefault();
const m = document.getElementById('measurement-visual-modal');
if (m) {
m.classList.remove('hidden');
m.classList.add('flex');
}
}
function hideMeasurementVisual() {
const m = document.getElementById('measurement-visual-modal');
if (m) {
m.classList.remove('flex');
m.classList.add('hidden');
}
}

function hidePDFPreview() {
const m = document.getElementById('pdf-preview-modal');
if (m) {
m.classList.remove('flex');
m.classList.add('hidden');
}
// Clean up blob URL
if (currentFilledPdfUrl) {
URL.revokeObjectURL(currentFilledPdfUrl);
currentFilledPdfUrl = null;
}
const frame = document.getElementById('pdf-preview-frame');
if (frame) frame.src = 'about:blank';
}

async function fillPdfFromForm(formData) {
// Support both global names that the pdf-lib browser bundle may use
const PDFLibNS = window.PDFLib || (typeof PDFLib !== 'undefined' ? PDFLib : null);
if (!PDFLibNS || !PDFLibNS.PDFDocument) {
console.error('pdf-lib not loaded. Make sure the script tag is present and loaded.');
throw new Error('PDF library (pdf-lib) not loaded.');
}

const { PDFDocument } = PDFLibNS;

// Load the original fillable PDF (relative to this page in the project)
const pdfUrl = PDF_FILLABLE_URL;
let existingPdfBytes;
try {
const res = await fetch(pdfUrl);
if (!res.ok) throw new Error('Failed to fetch PDF: ' + res.status);
existingPdfBytes = await res.arrayBuffer();
} catch (fetchErr) {
console.error('Could not load the fillable PDF template:', fetchErr);
throw fetchErr;
}

const pdfDoc = await PDFDocument.load(existingPdfBytes);
const form = pdfDoc.getForm();

// Debug: list what fields the PDF actually exposes at runtime
let availableFields = [];
try {
availableFields = form.getFields().map(f => {
const name = f.getName ? f.getName() : 'unnamed';
const type = f.constructor ? f.constructor.name : 'unknown';
return `${name} (${type})`;
});
console.log('PDF form fields detected by pdf-lib:', availableFields);
} catch (listErr) {
console.warn('Could not list PDF fields for debug:', listErr);
}

if (availableFields.length === 0) {
  console.warn('%c[Warning] No standard AcroForm fields detected in the PDF. Using data summary fallback.', 'color:#b45309; font-weight:bold');
}

// Mapping: web form value → exact PDF field name
const mappings = {
project_vessel: formData.get('project_vessel'),
quantity: formData.get('quantity'),
glass_width: formData.get('glass_width'),
glass_height: formData.get('glass_height'),
in_voltage: formData.get('in_voltage'),
wiper_type: formData.get('wiper_type'),
motor_mount: formData.get('motor_mount'),
a: formData.get('dimA'),
r: formData.get('dimR'),
x: formData.get('dimX'),
t: formData.get('dimT'),
i: formData.get('dimI'),
};

let fieldsSet = 0;
for (const [fieldName, value] of Object.entries(mappings)) {
if (value == null || value === '') continue;

const strValue = String(value);
let setSuccess = false;

if (availableFields.length === 0) {
// We already know it will fail — skip noisy errors
continue;
}

// Primary: try as text field (most of your fields are text)
try {
const textField = form.getTextField(fieldName);
textField.setText(strValue);
console.log(`Set text field "${fieldName}" = "${strValue}"`);
setSuccess = true;
fieldsSet++;
} catch (textErr) {
// Not a text field or name mismatch
}

if (!setSuccess) {
// Fallback: generic getField (works in pdf-lib for most widget types)
try {
const genericField = form.getField(fieldName);
if (genericField.setText) {
genericField.setText(strValue);
console.log(`Set via generic.setText "${fieldName}" = "${strValue}"`);
setSuccess = true;
fieldsSet++;
} else if (genericField.setValue) {
  // Best for dropdown / choice fields — pass the exact export value of the option
  genericField.setValue(strValue);
  console.log(`Set via generic.setValue "${fieldName}" = "${strValue}"`);
  setSuccess = true;
  fieldsSet++;
} else if (genericField.select) {
  genericField.select(strValue);
  console.log(`Selected via generic.select "${fieldName}" = "${strValue}"`);
  setSuccess = true;
  fieldsSet++;
} else if (genericField.check) {
  const v = strValue.toLowerCase();
  if (['true', 'yes', '1', 'inside', 'outside', 'straight line', 'pantograph', 'pendulum'].includes(v)) {
    genericField.check();
    console.log(`Checked "${fieldName}"`);
    setSuccess = true;
    fieldsSet++;
  }
}
} catch (genErr) {
console.warn(`Could not set field "${fieldName}":`, genErr.message || genErr);
}
}
}

console.log(`Successfully set ${fieldsSet} fields.`);

const filledPdfBytes = await pdfDoc.save();
const filledBlob = new Blob([filledPdfBytes], { type: 'application/pdf' });

// Attach metadata so caller knows if we actually filled anything
filledBlob._fieldsSet = fieldsSet;
return filledBlob;
}

async function submitWindowForm(e) {
e.preventDefault();
const form = e.target;
const formData = new FormData(form);
window.lastFormDataForDownload = formData; // so Download button can produce a useful summary

// Try to generate the filled PDF preview
let filledBlob = null;
try {
filledBlob = await fillPdfFromForm(formData);
} catch (err) {
console.warn('PDF fill failed, falling back to demo summary:', err);
// Fallback to simple success (original behavior)
showDemoSuccess(form, formData);
return;
}

if (filledBlob) {
// Create preview URL
if (currentFilledPdfUrl) URL.revokeObjectURL(currentFilledPdfUrl);
currentFilledPdfUrl = URL.createObjectURL(filledBlob);

const wasActuallyFilled = filledBlob._fieldsSet > 0;

// Show the preview modal with the filled PDF
const modal = document.getElementById('pdf-preview-modal');
const frame = document.getElementById('pdf-preview-frame');

if (frame) {
  frame.src = currentFilledPdfUrl;
}

if (modal) {
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}
} else {
  showDemoSuccess(form, formData);
}
}



function showDemoSuccess(form, formData) {
// Original demo success (updated with new fields)
const wiperType = formData.get('wiper_type') || '—';
const motorMount = formData.get('motor_mount') || '—';

const summary = `
<div class="p-6">
<i class="fa-solid fa-check-circle text-emerald-500 text-3xl"></i>
<div class="font-semibold mt-4">Window data submitted successfully (demo).</div>
<div class="text-sm mt-3 bg-white border p-4 rounded text-left text-xs">
<strong>Summary:</strong><br>
Vessel/Project: ${formData.get('project_vessel') || '—'}<br>
Glass: ${formData.get('glass_width') || '?'} × ${formData.get('glass_height') || '?'} mm<br>
Qty: ${formData.get('quantity') || '1'} &nbsp; Voltage: ${formData.get('in_voltage') || '—'}<br>
Wiper Type: ${wiperType} &nbsp; Motor Mount: ${motorMount}<br>
Dims — A: ${formData.get('dimA') || '—'}° &nbsp; R: ${formData.get('dimR') || '—'}mm &nbsp; X: ${formData.get('dimX') || '—'}mm &nbsp; T: ${formData.get('dimT') || '—'}mm &nbsp; I: ${formData.get('dimI') || '—'}mm
</div>
<div class="text-xs text-slate-500 mt-3">In a live system this would be sent to In-Mar for quoting (with the filled PDF attached). You can also request a full quote from the main site.</div>
<div class="mt-4 flex gap-3">
<button onclick="window.location.href='index.html'" class="flex-1 py-2 border rounded text-sm">Return Home</button>
<button onclick="window.location.href='products.html'" class="flex-1 py-2 bg-sky-600 text-white rounded text-sm">View Products</button>
</div>
</div>
`;
form.outerHTML = summary;
}

function downloadFilledPDF() {
  if (currentFilledPdfUrl) {
    // Now that auto-fill works, this downloads the actual filled PDF so the user can print/save it.
    const a = document.createElement('a');
    a.href = currentFilledPdfUrl;
    a.download = 'wiper_info_sheet_filled.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }

  // Fallback only if something went wrong with the fill (keeps the old jsPDF behavior)
  const { jsPDF } = window.jspdf || {};
  if (jsPDF && window.lastFormDataForDownload) {
    try {
      const formData = window.lastFormDataForDownload;
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('Wiper Window Data Submission', 20, 20);
      doc.setFontSize(10);
      doc.text(`Generated: ${new Date().toLocaleString()}`, 20, 28);

      let y = 40;
      const addLine = (label, value) => {
        doc.text(`${label}: ${value || '—'}`, 20, y);
        y += 8;
      };

      addLine('Project / Vessel', formData.get('project_vessel'));
      addLine('Quantity', formData.get('quantity'));
      addLine('Glass Width (mm)', formData.get('glass_width'));
      addLine('Glass Height (mm)', formData.get('glass_height'));
      addLine('Input Voltage', formData.get('in_voltage'));
      addLine('Wiper Type', formData.get('wiper_type'));
      addLine('Motor Mount', formData.get('motor_mount'));

      y += 4;
      doc.text('Installation Dimensions', 20, y); y += 8;
      addLine('A — Angle of glass (°)', formData.get('dimA'));
      addLine('R — Glass to mounting surface (mm)', formData.get('dimR'));
      addLine('X — Available mounting space (mm)', formData.get('dimX'));
      addLine('T — Bulkhead thickness (mm)', formData.get('dimT'));
      addLine('I — Insulation thickness (mm)', formData.get('dimI'));

      doc.save('wiper_window_data_summary.pdf');
      return;
    } catch (e) {
      console.warn('jsPDF data summary failed', e);
    }
  }

  alert('No filled PDF available to download.');
}

function printFilledPDF() {
if (!currentFilledPdfUrl) return;
// Open in a new tab/window so the user can use the browser's print (cleaner for PDF)
const win = window.open(currentFilledPdfUrl, '_blank');
if (win) {
// Give it a moment then suggest print
setTimeout(() => {
try { win.focus(); } catch(e){}
}, 400);
} else {
alert('Please allow popups to open the filled PDF for printing.');
}
}

function confirmSubmitAfterPreview() {
// User approved the preview — now do the "submit"
hidePDFPreview();

// We need to find the original form (it may have been replaced in some flows, but here we just show success)
// For simplicity in this static demo, show a success message. In real use you'd POST the data + the filled PDF.
const mainContent = document.querySelector('.max-w-3xl');
if (mainContent) {
mainContent.innerHTML = `
<div class="max-w-2xl mx-auto p-8 bg-white border rounded-2xl">
<i class="fa-solid fa-check-circle text-emerald-500 text-4xl"></i>
<div class="font-semibold text-xl mt-4">Thank you — your window data has been submitted (demo).</div>
<p class="mt-3 text-slate-600">The filled PDF has been generated and would normally be attached to your quote request and emailed to the In-Mar team.</p>
<div class="mt-6 flex gap-3">
<a href="index.html" class="flex-1 text-center py-2.5 border rounded-xl">Return Home</a>
<a href="products.html" class="flex-1 text-center py-2.5 bg-sky-600 text-white rounded-xl">Browse More Products</a>
</div>
</div>
`;
}
}

// Make sure pdf-lib is ready (the script is at the bottom)
window.addEventListener('load', function() {
if (typeof PDFLib === 'undefined' && typeof window.PDFLib === 'undefined') {
console.info('%c[Info] pdf-lib not detected — PDF preview/filling will use fallback demo mode. Open DevTools Console (F12) for details when submitting.', 'color:#64748b');
}
});