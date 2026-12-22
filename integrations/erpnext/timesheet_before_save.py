# ERPNext Server Script: DocType Event / Timesheet / Before Save.
# The unique database index is the arbiter for simultaneous starts.
if (doc.note or "").startswith("TockeryTimer:"):
    running_rows = [row for row in doc.time_logs if row.from_time and not row.completed]
    if len(running_rows) > 1:
        frappe.throw("Ein Tockery-Timesheet darf nur einen laufenden Timer enthalten.")
    if running_rows:
        if not doc.employee or not doc.user or doc.user != doc.owner:
            frappe.throw("Der Tockery-Timer muss dem ERPNext-Benutzer des Mitarbeiters gehören.")
        doc.custom_tockery_running_user = doc.user
    else:
        doc.custom_tockery_running_user = None
else:
    doc.custom_tockery_running_user = None
