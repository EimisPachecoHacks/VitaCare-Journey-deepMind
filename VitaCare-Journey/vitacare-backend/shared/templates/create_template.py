#!/usr/bin/env python3
"""
VitaCare Journey - Clinical Report Template Generator

Generates a professional Word document template using Foxit Document Generation
{{token}} syntax. The output file is `clinical_report_template.docx` in the
same directory as this script.

Usage:
    python create_template.py
"""

import os
from pathlib import Path

from docx import Document
from docx.shared import Inches, Pt, Cm, RGBColor, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn, nsdecls
from docx.oxml import parse_xml

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
BLUE = RGBColor(0x25, 0x63, 0xEB)          # #2563EB  - brand accent
DARK_TEXT = RGBColor(0x1E, 0x29, 0x3B)      # #1E293B  - near-black
GRAY_TEXT = RGBColor(0x64, 0x74, 0x8B)      # #64748B  - secondary text
LIGHT_BG = "F1F5F9"                          # alternating row fill
WHITE_BG = "FFFFFF"
HEADER_BG = "2563EB"                         # blue header row
FONT_NAME = "Calibri"
MARGIN = Inches(1)

SCRIPT_DIR = Path(__file__).resolve().parent


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def set_cell_shading(cell, color_hex: str):
    """Apply background shading to a table cell."""
    shading = parse_xml(
        f'<w:shd {nsdecls("w")} w:fill="{color_hex}" w:val="clear"/>'
    )
    cell._tc.get_or_add_tcPr().append(shading)


def set_cell_border(cell, **kwargs):
    """Set individual borders on a cell.

    Usage: set_cell_border(cell, top=("single","4","auto"), ...)
    Keys: top, bottom, left, right, insideH, insideV
    """
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcBorders = tcPr.find(qn("w:tcBorders"))
    if tcBorders is None:
        tcBorders = parse_xml(f"<w:tcBorders {nsdecls('w')}/>")
        tcPr.append(tcBorders)
    for edge, (val, sz, color) in kwargs.items():
        element = tcBorders.find(qn(f"w:{edge}"))
        if element is None:
            element = parse_xml(
                f'<w:{edge} {nsdecls("w")} w:val="{val}" w:sz="{sz}" '
                f'w:space="0" w:color="{color}"/>'
            )
            tcBorders.append(element)


def remove_table_borders(table):
    """Remove all borders from a table."""
    tbl = table._tbl
    tblPr = tbl.tblPr if tbl.tblPr is not None else parse_xml(
        f"<w:tblPr {nsdecls('w')}/>"
    )
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'  <w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f'  <w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f'  <w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f'  <w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f'  <w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f'  <w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        f"</w:tblBorders>"
    )
    existing = tblPr.find(qn("w:tblBorders"))
    if existing is not None:
        tblPr.remove(existing)
    tblPr.append(borders)


def style_table_with_blue_header(table, has_header=True):
    """Apply clean styling: blue header row, alternating gray/white body."""
    tbl = table._tbl
    tblPr = tbl.tblPr if tbl.tblPr is not None else parse_xml(
        f"<w:tblPr {nsdecls('w')}/>"
    )
    # Light outer border only
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'  <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
        f'  <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
        f'  <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
        f'  <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>'
        f'  <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
        f'  <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>'
        f"</w:tblBorders>"
    )
    existing = tblPr.find(qn("w:tblBorders"))
    if existing is not None:
        tblPr.remove(existing)
    tblPr.append(borders)

    for i, row in enumerate(table.rows):
        for cell in row.cells:
            if i == 0 and has_header:
                set_cell_shading(cell, HEADER_BG)
                for p in cell.paragraphs:
                    for run in p.runs:
                        run.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
                        run.bold = True
            elif (i % 2 == 0 and has_header) or (i % 2 == 1 and not has_header):
                set_cell_shading(cell, LIGHT_BG)
            else:
                set_cell_shading(cell, WHITE_BG)


def add_run(paragraph, text, bold=False, size=Pt(11), color=DARK_TEXT,
            font_name=FONT_NAME, italic=False):
    """Append a styled run to a paragraph."""
    run = paragraph.add_run(text)
    run.bold = bold
    run.italic = italic
    run.font.size = size
    run.font.color.rgb = color
    run.font.name = font_name
    return run


def add_heading_styled(doc, text, level=1):
    """Add a heading with the brand blue color."""
    heading = doc.add_heading(level=level)
    run = heading.add_run(text)
    run.font.color.rgb = BLUE
    run.font.name = FONT_NAME
    run.bold = True
    if level == 1:
        run.font.size = Pt(18)
    elif level == 2:
        run.font.size = Pt(14)
    else:
        run.font.size = Pt(12)
    return heading


def add_spacer(doc, height_pt=6):
    """Add a small vertical spacer paragraph."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(height_pt)
    pf = p.paragraph_format
    pf.line_spacing = Pt(height_pt)
    return p


def set_col_widths(table, widths):
    """Set column widths on a table (list of Inches/Emu values)."""
    for row in table.rows:
        for idx, width in enumerate(widths):
            if idx < len(row.cells):
                row.cells[idx].width = width


def add_kv_row(table, label, value, row_idx):
    """Populate a key/value row with styling."""
    cells = table.rows[row_idx].cells
    p_label = cells[0].paragraphs[0]
    p_label.clear()
    add_run(p_label, label, bold=True, size=Pt(10), color=GRAY_TEXT)

    p_value = cells[1].paragraphs[0]
    p_value.clear()
    add_run(p_value, value, size=Pt(10))


def add_blue_divider(doc):
    """Insert a thin blue horizontal rule."""
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(4)
    # Use bottom border on the paragraph to simulate a line
    pPr = p._p.get_or_add_pPr()
    pBdr = parse_xml(
        f'<w:pBdr {nsdecls("w")}>'
        f'  <w:bottom w:val="single" w:sz="6" w:space="1" w:color="2563EB"/>'
        f"</w:pBdr>"
    )
    pPr.append(pBdr)
    return p


# ---------------------------------------------------------------------------
# Main builder
# ---------------------------------------------------------------------------

def build_template(include_hair=True):
    doc = Document()

    # -- Page setup ----------------------------------------------------------
    section = doc.sections[0]
    section.top_margin = MARGIN
    section.bottom_margin = MARGIN
    section.left_margin = MARGIN
    section.right_margin = MARGIN
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)

    # -- Default font --------------------------------------------------------
    style = doc.styles["Normal"]
    font = style.font
    font.name = FONT_NAME
    font.size = Pt(10)
    font.color.rgb = DARK_TEXT

    # -----------------------------------------------------------------------
    # 1. HEADER
    # -----------------------------------------------------------------------
    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_p.paragraph_format.space_after = Pt(2)
    add_run(title_p, "VITACARE JOURNEY", bold=True, size=Pt(28), color=BLUE)

    subtitle_p = doc.add_paragraph()
    subtitle_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle_p.paragraph_format.space_before = Pt(0)
    subtitle_p.paragraph_format.space_after = Pt(2)
    add_run(subtitle_p, "Clinical Assessment Report", bold=True, size=Pt(14),
            color=DARK_TEXT)

    subtitle2_p = doc.add_paragraph()
    subtitle2_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle2_p.paragraph_format.space_before = Pt(0)
    subtitle2_p.paragraph_format.space_after = Pt(4)
    add_run(subtitle2_p, "AI-Powered Simulation & Recovery Analysis",
            size=Pt(11), color=GRAY_TEXT, italic=True)

    date_p = doc.add_paragraph()
    date_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    date_p.paragraph_format.space_before = Pt(0)
    date_p.paragraph_format.space_after = Pt(2)
    add_run(date_p, "Generated: ", size=Pt(10), color=GRAY_TEXT)
    add_run(date_p, "{{reportDate}}", size=Pt(10), color=DARK_TEXT, bold=True)

    add_blue_divider(doc)

    # -----------------------------------------------------------------------
    # 2. PATIENT INFORMATION
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "PATIENT INFORMATION", level=2)

    patient_data = [
        ("Case ID", "{{caseId}}"),
        ("Patient", "{{patientName}}"),
        ("National ID", "{{nationalId}}"),
        ("Age", "{{patientAge}}"),
        ("Gender", "{{patientGender}}"),
        ("Procedure", "{{procedureLabel}}"),
        ("Access PIN", "{{patientAccessPin}}"),
    ]

    # 2-column layout: label | value  (use a 4-col table for 2 side-by-side pairs)
    rows_needed = (len(patient_data) + 1) // 2
    table_pi = doc.add_table(rows=rows_needed, cols=4)
    table_pi.alignment = WD_TABLE_ALIGNMENT.CENTER
    remove_table_borders(table_pi)

    set_col_widths(table_pi, [Inches(1.4), Inches(1.9), Inches(1.4), Inches(1.9)])

    for idx, (label, value) in enumerate(patient_data):
        row_i = idx // 2
        col_offset = (idx % 2) * 2
        cell_label = table_pi.rows[row_i].cells[col_offset]
        cell_value = table_pi.rows[row_i].cells[col_offset + 1]

        p_l = cell_label.paragraphs[0]
        p_l.clear()
        add_run(p_l, label + ":", bold=True, size=Pt(10), color=GRAY_TEXT)
        p_l.paragraph_format.space_before = Pt(3)
        p_l.paragraph_format.space_after = Pt(3)

        p_v = cell_value.paragraphs[0]
        p_v.clear()
        add_run(p_v, value, size=Pt(10), color=DARK_TEXT)
        p_v.paragraph_format.space_before = Pt(3)
        p_v.paragraph_format.space_after = Pt(3)

    # Shade alternating rows lightly
    for i, row in enumerate(table_pi.rows):
        bg = LIGHT_BG if i % 2 == 0 else WHITE_BG
        for cell in row.cells:
            set_cell_shading(cell, bg)

    add_spacer(doc, 8)

    # -----------------------------------------------------------------------
    # 3. CLINICAL SUMMARY
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "CLINICAL SUMMARY", level=2)

    conf_p = doc.add_paragraph()
    conf_p.paragraph_format.space_after = Pt(4)
    add_run(conf_p, "Confidence Score: ", bold=True, size=Pt(11), color=DARK_TEXT)
    add_run(conf_p, "{{confidenceScore}}%", bold=True, size=Pt(14), color=BLUE)

    summary_p = doc.add_paragraph()
    summary_p.paragraph_format.space_after = Pt(6)
    add_run(summary_p, "{{summaryText}}", size=Pt(10), color=DARK_TEXT)

    add_blue_divider(doc)

    # -----------------------------------------------------------------------
    # 4. CLINICAL DETAILS
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "CLINICAL DETAILS", level=2)

    clinical_rows = []
    if include_hair:
        clinical_rows.append(("Classification", "{{norwoodStage}}"))
        clinical_rows.append(("Graft Count", "{{graftCount}}"))
    clinical_rows += [
        ("Estimated Cost", "${{costMin}} - ${{costMax}}"),
        ("Technique", "{{technique}}"),
        ("Technique Details", "{{techniqueDescription}}"),
        ("Surgery Duration", "{{surgeryDuration}}"),
        ("Recovery Time", "{{recoveryTime}}"),
        ("Anesthesia", "{{anesthesiaType}}"),
        ("Success Rate", "{{survivalRate}}"),
        ("Sessions", "{{recommendedSessions}}"),
    ]

    table_cd = doc.add_table(rows=len(clinical_rows) + 1, cols=2)
    table_cd.alignment = WD_TABLE_ALIGNMENT.CENTER

    # Header row
    hdr = table_cd.rows[0].cells
    p0 = hdr[0].paragraphs[0]; p0.clear()
    add_run(p0, "Parameter", bold=True, size=Pt(10))
    p1 = hdr[1].paragraphs[0]; p1.clear()
    add_run(p1, "Value", bold=True, size=Pt(10))

    for i, (label, value) in enumerate(clinical_rows, start=1):
        add_kv_row(table_cd, label, value, i)

    set_col_widths(table_cd, [Inches(2.2), Inches(4.3)])
    style_table_with_blue_header(table_cd)

    add_spacer(doc, 8)

    # -----------------------------------------------------------------------
    # 5. HAIR ANALYSIS (only in hair template)
    # -----------------------------------------------------------------------
    if include_hair:
        add_heading_styled(doc, "HAIR ANALYSIS", level=2)

        hair_props = [
            ("Thickness", "{{hairThickness}}"),
            ("Texture", "{{hairTexture}}"),
            ("Color", "{{hairColor}}"),
            ("Donor Health", "{{hairDonorHealth}}"),
            ("Frontal Priority", "{{hairFrontalPriority}}%"),
        ]

        table_ha = doc.add_table(rows=len(hair_props) + 1, cols=2)
        table_ha.alignment = WD_TABLE_ALIGNMENT.CENTER

        hdr = table_ha.rows[0].cells
        p0 = hdr[0].paragraphs[0]; p0.clear()
        add_run(p0, "Property", bold=True, size=Pt(10))
        p1 = hdr[1].paragraphs[0]; p1.clear()
        add_run(p1, "Value", bold=True, size=Pt(10))

        for i, (label, value) in enumerate(hair_props, start=1):
            add_kv_row(table_ha, label, value, i)

        set_col_widths(table_ha, [Inches(2.2), Inches(4.3)])
        style_table_with_blue_header(table_ha)

        add_spacer(doc, 6)

        # Graft distribution sub-section
        sub_h = doc.add_paragraph()
        sub_h.paragraph_format.space_before = Pt(6)
        sub_h.paragraph_format.space_after = Pt(4)
        add_run(sub_h, "Graft Distribution", bold=True, size=Pt(12), color=BLUE)

        graft_dist = [
            ("Hairline", "{{graftHairline}}%"),
            ("Mid-Scalp", "{{graftMidScalp}}%"),
            ("Crown", "{{graftCrown}}%"),
            ("Temples", "{{graftTemples}}%"),
        ]

        table_gd = doc.add_table(rows=len(graft_dist) + 1, cols=2)
        table_gd.alignment = WD_TABLE_ALIGNMENT.CENTER

        hdr = table_gd.rows[0].cells
        p0 = hdr[0].paragraphs[0]; p0.clear()
        add_run(p0, "Zone", bold=True, size=Pt(10))
        p1 = hdr[1].paragraphs[0]; p1.clear()
        add_run(p1, "Allocation", bold=True, size=Pt(10))

        for i, (label, value) in enumerate(graft_dist, start=1):
            add_kv_row(table_gd, label, value, i)

        set_col_widths(table_gd, [Inches(2.2), Inches(4.3)])
        style_table_with_blue_header(table_gd)

    add_blue_divider(doc)

    # -----------------------------------------------------------------------
    # 6. RECOVERY TIMELINE (repeating table)
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "RECOVERY TIMELINE", level=2)

    # Foxit repeating-row marker BEFORE the table
    marker_start = doc.add_paragraph()
    marker_start.paragraph_format.space_after = Pt(2)
    add_run(marker_start, "{{TableStart:recoveryPhases}}", size=Pt(1),
            color=RGBColor(0xFF, 0xFF, 0xFF))  # invisible token

    table_rt = doc.add_table(rows=2, cols=3)
    table_rt.alignment = WD_TABLE_ALIGNMENT.CENTER

    # Header
    headers = ["Phase", "Timeframe", "Description"]
    for idx, h_text in enumerate(headers):
        p = table_rt.rows[0].cells[idx].paragraphs[0]
        p.clear()
        add_run(p, h_text, bold=True, size=Pt(10))

    # Data row with tokens
    tokens = ["{{phaseName}}", "{{label}}", "{{description}}"]
    for idx, tok in enumerate(tokens):
        p = table_rt.rows[1].cells[idx].paragraphs[0]
        p.clear()
        add_run(p, tok, size=Pt(10))

    set_col_widths(table_rt, [Inches(1.5), Inches(1.5), Inches(3.5)])
    style_table_with_blue_header(table_rt)

    # Foxit repeating-row marker AFTER the table
    marker_end = doc.add_paragraph()
    marker_end.paragraph_format.space_before = Pt(2)
    add_run(marker_end, "{{TableEnd:recoveryPhases}}", size=Pt(1),
            color=RGBColor(0xFF, 0xFF, 0xFF))  # invisible token

    add_spacer(doc, 8)
    add_blue_divider(doc)

    # -----------------------------------------------------------------------
    # 7. WEB RESEARCH SUMMARY
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "WEB RESEARCH SUMMARY", level=2)

    research_p = doc.add_paragraph()
    research_p.paragraph_format.space_after = Pt(6)
    add_run(research_p, "{{searchEnrichedSummary}}", size=Pt(10), color=DARK_TEXT)

    add_blue_divider(doc)

    # -----------------------------------------------------------------------
    # 8. DISCLAIMER & SIGNATURES
    # -----------------------------------------------------------------------
    add_heading_styled(doc, "DISCLAIMER", level=2)

    disc_p = doc.add_paragraph()
    disc_p.paragraph_format.space_after = Pt(12)
    add_run(disc_p, "{{clinicalDisclaimer}}", size=Pt(9), color=GRAY_TEXT,
            italic=True)

    add_blue_divider(doc)
    add_spacer(doc, 20)

    # Signature block
    sig_table = doc.add_table(rows=3, cols=2)
    sig_table.alignment = WD_TABLE_ALIGNMENT.CENTER
    remove_table_borders(sig_table)
    set_col_widths(sig_table, [Inches(3.25), Inches(3.25)])

    # Row 0 -- signature lines
    for idx in range(2):
        cell = sig_table.rows[0].cells[idx]
        p = cell.paragraphs[0]
        p.clear()
        add_run(p, "_" * 40, size=Pt(10), color=GRAY_TEXT)
        p.paragraph_format.space_after = Pt(2)

    # Row 1 -- labels
    labels = ["Attending Physician", "Patient / Guardian"]
    for idx, lbl in enumerate(labels):
        cell = sig_table.rows[1].cells[idx]
        p = cell.paragraphs[0]
        p.clear()
        add_run(p, lbl, bold=True, size=Pt(10), color=DARK_TEXT)
        p.paragraph_format.space_after = Pt(0)

    # Row 2 -- date lines
    for idx in range(2):
        cell = sig_table.rows[2].cells[idx]
        p = cell.paragraphs[0]
        p.clear()
        add_run(p, "Date: _______________", size=Pt(10), color=GRAY_TEXT)
        p.paragraph_format.space_before = Pt(8)

    add_spacer(doc, 30)

    # Footer-like text
    footer_p = doc.add_paragraph()
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer_p.paragraph_format.space_before = Pt(20)
    add_run(footer_p, "VitaCare Journey  |  AI-Powered Clinical Simulation Platform",
            size=Pt(8), color=GRAY_TEXT, italic=True)

    confidential_p = doc.add_paragraph()
    confidential_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    confidential_p.paragraph_format.space_before = Pt(2)
    add_run(confidential_p, "CONFIDENTIAL - FOR MEDICAL USE ONLY",
            size=Pt(8), color=BLUE, bold=True)

    # -- Save ---------------------------------------------------------------
    suffix = "hair" if include_hair else "general"
    output_path = SCRIPT_DIR / f"clinical_report_template_{suffix}.docx"
    doc.save(str(output_path))
    print(f"Template saved to: {output_path}")
    return output_path


if __name__ == "__main__":
    build_template(include_hair=True)
    build_template(include_hair=False)
