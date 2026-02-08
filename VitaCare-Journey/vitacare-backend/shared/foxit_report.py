"""
Foxit PDF Report Generator for VitaCare Journey.

Generates a professional clinical report PDF using:
1. Foxit Document Generation API — fills a .docx template with patient data → PDF
2. Foxit PDF Services API — compresses the generated PDF for download

API Docs: https://docs.developer-api.foxit.com/
"""

import os
import base64
import time
import logging
import requests
from typing import Dict, Any

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)

# Foxit API configuration
FOXIT_BASE_URL = "https://na1.fusion.foxit.com"

# Foxit credentials — both APIs use custom headers (client_id / client_secret)
# DocGen and PDF Services can have separate or shared credentials
FOXIT_DOCGEN_CLIENT_ID = os.getenv("FOXIT_DOCGEN_CLIENT_ID", "") or os.getenv("FOXIT_CLIENT_ID", "")
FOXIT_DOCGEN_CLIENT_SECRET = os.getenv("FOXIT_DOCGEN_CLIENT_SECRET", "") or os.getenv("FOXIT_CLIENT_SECRET", "")
FOXIT_PDF_CLIENT_ID = os.getenv("FOXIT_PDF_CLIENT_ID", "") or os.getenv("FOXIT_CLIENT_ID", "")
FOXIT_PDF_CLIENT_SECRET = os.getenv("FOXIT_PDF_CLIENT_SECRET", "") or os.getenv("FOXIT_CLIENT_SECRET", "")

# Template paths
TEMPLATE_DIR = os.path.join(os.path.dirname(__file__), "templates")
TEMPLATE_HAIR = os.path.join(TEMPLATE_DIR, "clinical_report_template_hair.docx")
TEMPLATE_GENERAL = os.path.join(TEMPLATE_DIR, "clinical_report_template_general.docx")


def _docgen_headers() -> Dict[str, str]:
    """Custom header auth for Document Generation API."""
    return {
        "client_id": FOXIT_DOCGEN_CLIENT_ID,
        "client_secret": FOXIT_DOCGEN_CLIENT_SECRET,
    }


def _pdf_services_headers() -> Dict[str, str]:
    """Custom header auth for PDF Services API."""
    return {
        "client_id": FOXIT_PDF_CLIENT_ID,
        "client_secret": FOXIT_PDF_CLIENT_SECRET,
    }


def _read_template_base64(is_hair: bool) -> str:
    """Read the appropriate .docx template and return as base64 string."""
    template_file = TEMPLATE_HAIR if is_hair else TEMPLATE_GENERAL
    logger.info("[Foxit] Reading template: %s (is_hair=%s)", template_file, is_hair)
    if not os.path.exists(template_file):
        if os.path.exists(TEMPLATE_DIR):
            logger.error("[Foxit] Template dir contents: %s", os.listdir(TEMPLATE_DIR))
        raise FileNotFoundError(f"Report template not found: {template_file}")
    file_size = os.path.getsize(template_file)
    logger.info("[Foxit] Template file size: %d bytes", file_size)
    with open(template_file, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("utf-8")
    logger.info("[Foxit] Template base64 length: %d chars", len(b64))
    return b64


# ---------------------------------------------------------------------------
# Foxit Document Generation API (synchronous)
# ---------------------------------------------------------------------------

def _generate_pdf_from_template(template_b64: str, document_values: Dict[str, Any]) -> bytes:
    """
    Call Foxit Document Generation API to fill a .docx template with data
    and produce a PDF. Returns raw PDF bytes.
    """
    url = f"{FOXIT_BASE_URL}/document-generation/api/GenerateDocumentBase64"
    payload = {
        "outputFormat": "pdf",
        "documentValues": document_values,
        "base64FileString": template_b64,
    }

    logger.info("[Foxit] POST %s", url)
    logger.info("[Foxit] Payload keys: %s", list(payload.keys()))
    logger.info("[Foxit] documentValues keys: %s", list(document_values.keys()))
    logger.info("[Foxit] template base64 length: %d", len(template_b64))

    try:
        resp = requests.post(url, json=payload, headers={**_docgen_headers(), "Content-Type": "application/json"}, timeout=120)
    except requests.exceptions.RequestException as e:
        logger.error("[Foxit] Request exception during Document Generation: %s", e)
        raise

    logger.info("[Foxit] Response status: %d", resp.status_code)
    logger.info("[Foxit] Response headers: %s", dict(resp.headers))

    if resp.status_code != 200:
        logger.error("[Foxit] Document Generation FAILED — HTTP %d", resp.status_code)
        logger.error("[Foxit] Response body: %s", resp.text[:2000])
        resp.raise_for_status()

    result = resp.json()
    logger.info("[Foxit] Response JSON keys: %s", list(result.keys()))

    b64_pdf = result.get("base64FileString")
    if not b64_pdf:
        logger.error("[Foxit] No base64FileString in response. Full response: %s", str(result)[:2000])
        raise RuntimeError(f"Foxit Document Generation returned no PDF: {result}")

    logger.info("[Foxit] Document generated successfully (%d chars base64)", len(b64_pdf))
    return base64.b64decode(b64_pdf)


# ---------------------------------------------------------------------------
# Foxit PDF Services API (async: upload → operation → poll → download)
# ---------------------------------------------------------------------------

def _upload_pdf(pdf_bytes: bytes) -> str:
    """Upload PDF to Foxit PDF Services. Returns documentId."""
    url = f"{FOXIT_BASE_URL}/pdf-services/api/documents/upload"
    files = {"file": ("report.pdf", pdf_bytes, "application/pdf")}

    logger.info("[Foxit] POST %s (upload %d bytes)", url, len(pdf_bytes))

    try:
        resp = requests.post(url, files=files, headers=_pdf_services_headers(), timeout=30)
    except requests.exceptions.RequestException as e:
        logger.error("[Foxit] Request exception during upload: %s", e)
        raise

    logger.info("[Foxit] Upload response status: %d", resp.status_code)
    if resp.status_code != 200:
        logger.error("[Foxit] Upload FAILED — HTTP %d: %s", resp.status_code, resp.text[:2000])
        resp.raise_for_status()

    result = resp.json()
    logger.info("[Foxit] Upload response JSON: %s", result)
    doc_id = result.get("documentId")
    if not doc_id:
        raise RuntimeError(f"Foxit upload returned no documentId: {result}")

    logger.info("[Foxit] PDF uploaded: documentId=%s", doc_id)
    return doc_id


def _compress_pdf(document_id: str) -> str:
    """Start PDF compression task. Returns taskId."""
    url = f"{FOXIT_BASE_URL}/pdf-services/api/documents/modify/pdf-compress"
    payload = {"documentId": document_id, "compressionLevel": "HIGH"}

    logger.info("[Foxit] POST %s", url)
    logger.info("[Foxit] Compress payload: %s", payload)

    try:
        resp = requests.post(url, json=payload, headers={**_pdf_services_headers(), "Content-Type": "application/json"}, timeout=30)
    except requests.exceptions.RequestException as e:
        logger.error("[Foxit] Request exception during compress: %s", e)
        raise

    logger.info("[Foxit] Compress response status: %d", resp.status_code)
    if resp.status_code != 200:
        logger.error("[Foxit] Compress FAILED — HTTP %d: %s", resp.status_code, resp.text[:2000])
        resp.raise_for_status()

    result = resp.json()
    logger.info("[Foxit] Compress response JSON: %s", result)
    task_id = result.get("taskId")
    if not task_id:
        raise RuntimeError(f"Foxit compress returned no taskId: {result}")

    logger.info("[Foxit] Compression started: taskId=%s", task_id)
    return task_id


def _poll_task(task_id: str, timeout: int = 120) -> str:
    """Poll task until COMPLETED. Returns resultDocumentId."""
    url = f"{FOXIT_BASE_URL}/pdf-services/api/tasks/{task_id}"
    headers = _pdf_services_headers()
    start = time.time()
    poll_count = 0

    logger.info("[Foxit] Polling task %s at %s", task_id, url)

    while time.time() - start < timeout:
        poll_count += 1
        try:
            resp = requests.get(url, headers=headers, timeout=10)
        except requests.exceptions.RequestException as e:
            logger.error("[Foxit] Poll request exception (attempt %d): %s", poll_count, e)
            time.sleep(2)
            continue

        logger.info("[Foxit] Poll #%d — HTTP %d", poll_count, resp.status_code)
        if resp.status_code != 200:
            logger.error("[Foxit] Poll FAILED — HTTP %d: %s", resp.status_code, resp.text[:2000])
            resp.raise_for_status()

        data = resp.json()
        status = data.get("status", "")
        logger.info("[Foxit] Poll #%d — status=%s, full response: %s", poll_count, status, data)

        if status == "COMPLETED":
            result_id = data.get("resultDocumentId") or data.get("documentId")
            logger.info("[Foxit] Task completed: resultDocumentId=%s", result_id)
            return result_id
        if status == "FAILED":
            logger.error("[Foxit] Task FAILED: %s", data)
            raise RuntimeError(f"Foxit task failed: {data.get('error', 'unknown')}")

        time.sleep(2)

    raise TimeoutError(f"Foxit task {task_id} polling timed out after {timeout}s ({poll_count} polls)")


def _download_document(document_id: str) -> bytes:
    """Download processed PDF. Returns raw bytes."""
    url = f"{FOXIT_BASE_URL}/pdf-services/api/documents/{document_id}/download"
    logger.info("[Foxit] GET %s", url)

    try:
        resp = requests.get(url, headers=_pdf_services_headers(), timeout=30, stream=True)
    except requests.exceptions.RequestException as e:
        logger.error("[Foxit] Request exception during download: %s", e)
        raise

    logger.info("[Foxit] Download response status: %d", resp.status_code)
    if resp.status_code != 200:
        logger.error("[Foxit] Download FAILED — HTTP %d: %s", resp.status_code, resp.text[:2000])
        resp.raise_for_status()

    content = resp.content
    logger.info("[Foxit] Downloaded result: %d bytes", len(content))
    return content


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def generate_clinical_report_pdf(report_data: Dict[str, Any]) -> str:
    """
    Generate a clinical PDF report via Foxit APIs.

    Steps:
    1. Read .docx template
    2. Build documentValues from report_data
    3. Generate PDF via Foxit Document Generation API
    4. Upload to Foxit PDF Services
    5. Compress (HIGH)
    6. Poll until done
    7. Download compressed PDF
    8. Return as base64 string

    Args:
        report_data: Dict with keys matching GenerateReportRequest fields

    Returns:
        Base64-encoded PDF string
    """
    logger.info("=" * 60)
    logger.info("[Foxit] === STARTING PDF GENERATION ===")
    logger.info("[Foxit] Base URL: %s", FOXIT_BASE_URL)
    logger.info("[Foxit] DocGen Client ID present: %s", bool(FOXIT_DOCGEN_CLIENT_ID))
    logger.info("[Foxit] PDF Services Client ID present: %s", bool(FOXIT_PDF_CLIENT_ID))
    logger.info("[Foxit] report_data keys: %s", list(report_data.keys()))
    logger.info("[Foxit] caseId: %s", report_data.get("caseId"))
    logger.info("=" * 60)

    # Detect procedure type for template selection
    procedure_id = report_data.get("procedureLabel", "").lower().replace(" ", "_")
    is_hair = "hair" in procedure_id
    logger.info("[Foxit] Procedure: '%s', is_hair: %s", procedure_id, is_hair)

    # 1. Read template
    logger.info("[Foxit] Step 1: Reading .docx template...")
    template_b64 = _read_template_base64(is_hair)

    # 2. Build documentValues
    analysis = report_data.get("analysis", {})
    clinical = analysis.get("clinicalInsights", {})
    hair = analysis.get("hairAnalysis", {})
    graft_dist = hair.get("graftDistribution", {})
    cost = analysis.get("estimatedCost", {})

    conf = analysis.get("confidenceScore", 0)
    conf_str = str(round(conf * 100)) if conf and conf <= 1 else str(round(conf)) if conf else "N/A"

    document_values = {
        "reportDate": time.strftime("%B %d, %Y"),
        "caseId": report_data.get("caseId", "N/A"),
        "patientName": report_data.get("patientName", "N/A"),
        "nationalId": report_data.get("nationalId", "N/A"),
        "patientAge": str(report_data.get("patientAge") or "N/A"),
        "patientGender": report_data.get("patientGender", "N/A"),
        "procedureLabel": report_data.get("procedureLabel", "N/A"),
        "summaryText": analysis.get("summaryText", "No clinical summary available."),
        "confidenceScore": conf_str,
        "norwoodStage": analysis.get("norwoodStage", "N/A"),
        "graftCount": str(analysis.get("graftCount", "N/A")),
        "costMin": f"{cost.get('min', 0):,.0f}" if cost.get("min") else "N/A",
        "costMax": f"{cost.get('max', 0):,.0f}" if cost.get("max") else "N/A",
        "technique": clinical.get("technique", "N/A"),
        "techniqueDescription": clinical.get("techniqueDescription", ""),
        "surgeryDuration": clinical.get("surgeryDuration", "N/A"),
        "recoveryTime": clinical.get("recoveryTime", "N/A"),
        "anesthesiaType": clinical.get("anesthesiaType", "N/A"),
        "survivalRate": clinical.get("survivalRate", "N/A"),
        "recommendedSessions": str(clinical.get("recommendedSessions", "N/A")),
        "patientAccessPin": report_data.get("patientAccessPin", "N/A"),
        "clinicalDisclaimer": report_data.get("clinicalDisclaimer", ""),
        # Web research
        "searchEnrichedSummary": analysis.get("searchEnrichedSummary", "No web research data available."),
    }

    # Hair analysis — only include for hair procedures (template won't have these tokens otherwise)
    if is_hair:
        document_values.update({
            "hairThickness": hair.get("thickness", "N/A"),
            "hairTexture": hair.get("texture", "N/A"),
            "hairColor": hair.get("color", "N/A"),
            "hairDonorHealth": hair.get("donorHealth", "N/A"),
            "hairFrontalPriority": str(hair.get("frontalPriorityPercent", "N/A")),
            "graftHairline": str(graft_dist.get("hairline", "N/A")),
            "graftMidScalp": str(graft_dist.get("midScalp", "N/A")),
            "graftCrown": str(graft_dist.get("crown", "N/A")),
            "graftTemples": str(graft_dist.get("temples", "N/A")),
        })

    # Recovery phases table
    recovery = report_data.get("recoveryPhases", [])
    document_values["recoveryPhases"] = [
        {
            "label": p.get("label", ""),
            "phaseName": p.get("phaseName", ""),
            "description": p.get("description", ""),
        }
        for p in recovery
    ]

    logger.info("[Foxit] Built documentValues with %d keys, %d recovery phases",
                len(document_values), len(recovery))

    # 3. Generate PDF from template
    logger.info("[Foxit] Step 3: Calling Document Generation API...")
    pdf_bytes = _generate_pdf_from_template(template_b64, document_values)
    logger.info("[Foxit] Step 3 DONE — Raw PDF size: %d bytes", len(pdf_bytes))

    # 4. Try optional compression via PDF Services (graceful fallback)
    try:
        logger.info("[Foxit] Step 4: Uploading PDF to PDF Services for compression...")
        doc_id = _upload_pdf(pdf_bytes)
        task_id = _compress_pdf(doc_id)
        result_doc_id = _poll_task(task_id)
        compressed_bytes = _download_document(result_doc_id)
        logger.info("[Foxit] Compression done — %d → %d bytes (%.0f%%)",
                    len(pdf_bytes), len(compressed_bytes),
                    len(compressed_bytes) / max(len(pdf_bytes), 1) * 100)
        final_bytes = compressed_bytes
    except Exception as compress_err:
        logger.warning("[Foxit] PDF Services compression skipped: %s — using raw PDF", compress_err)
        final_bytes = pdf_bytes

    # Return base64
    result_b64 = base64.b64encode(final_bytes).decode("utf-8")
    logger.info("[Foxit] === PDF GENERATION COMPLETE === (%d bytes, %d chars base64)", len(final_bytes), len(result_b64))
    return result_b64
