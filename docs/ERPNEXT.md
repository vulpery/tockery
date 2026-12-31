# ERPNext setup and sync behavior

Tockery uses the standard fields of ERPNext. Custom fields and server scripts are not needed. German labels in this document are the ones shown in the app.

## Allow the sign-in

Users enter their ERPNext domain and sign in through their default browser, including any SSO provider configured there. Administrators can enable this in two ways.

### Dynamic registration

Enable **Enable Dynamic Client Registration** in the **OAuth Settings** of ERPNext. Your Frappe version has to support public desktop clients with a loopback redirect. Tockery registers itself on the first sign-in and stores the public client ID for this domain. See [Frappe OAuth2](https://docs.frappe.io/framework/oauth2).

### Company build with a fixed client

Create a public **OAuth Client** in ERPNext:

| Field | Value |
| --- | --- |
| Grant Type | Authorization Code |
| Response Type | Code |
| Scope | `all` |
| Redirect URI and Default Redirect URI | `http://127.0.0.1:49167/oauth/callback` |

Then set the domain and client ID at build time. The client is only used for this exact domain.

```sh
TOCKERY_ERPNEXT_URL=https://erp.example.com TOCKERY_OAUTH_CLIENT_ID=public-client-id pnpm tauri build
```

See [Frappe OAuth 2](https://docs.frappe.io/framework/user/en/guides/integration/rest_api/oauth-2). Mobile builds use a different redirect, see [Mobile](MOBILE.md).

## Requirements

- Local port 49167 is free during the desktop sign-in.
- The user has exactly one active, readable Employee linked to their account.
- The user can access Project, Activity Type and Timesheet, and Task to link tasks.
- **Submit** permission on Timesheet to submit from the app.
- **Delete** permission on Timesheet to discard a shared timer.
- On Linux, a Secret Service such as GNOME Keyring is available.

The session is stored in the keyring of the operating system. The ERPNext system time zone can be set separately in the settings. Existing API key connections keep working. To switch, disconnect and sign in through the browser as the same user. Local entries and entries of a server stay in separate workspaces.

Try Tockery with a test timesheet before rolling it out, to check permissions, time zone and workflow on your instance.

## Sync

Tockery syncs after changes, on start and at regular intervals. It loads the accessible entries of the employee from the last 90 days and updates timesheets it already knows. Only your own drafts can be edited or deleted. ERPNext checks permissions and runs the approval workflow.

**Billing:** Tockery keeps the billing defaults of ERPNext, where new time rows are not billable by default. Mark them in ERPNext or through your existing server-side rules. ERPNext determines billing and costing rates.

**Interrupted uploads:** On the next sync, Tockery looks for your own row with the same start, end, project and activity. If the state on the server remains unclear, the entry is shown as **Unklar** (unclear).

**Concurrent changes:** ERPNext checks the modification time when saving. Before deleting a whole timesheet, Tockery checks it right before the request. ERPNext can still change the draft between these two calls, because the standard DELETE has no conditional variant.

## Monthly timesheets

New entries go into one draft timesheet per project, month and person. The draft carries an identifier such as `TockeryMonth:2026-12|PROJ-0001` in its `note` field. The field may contain other text as long as the identifier stays.

- The month follows the start of the entry in the ERPNext time zone.
- Entries without a project get their own monthly timesheet.
- After submission, late entries go into a supplementary timesheet.
- If the project or month changes, the row moves. Tockery removes it from the old timesheet first and keeps the data locally until the new row is confirmed.
- Existing individual timesheets stay unchanged.
- If two devices create the first entry of a month at the same time, two drafts can exist. All devices then keep using the same one.
- Keep the employee overlap check in ERPNext enabled. It makes rows unique and prevents duplicates.

### Submitting

**Timesheet** shows your entries of a project per month and submits the timesheet after confirmation. All entries of the month have to be synced and no timer may be running in it. Tockery stops if the timesheet has changed since the last sync.

With an active ERPNext workflow, Tockery offers the actions allowed there. Otherwise it submits the timesheet directly. While a draft waits for approval, its entries are read-only and new time goes into a supplementary timesheet. The workflow state is read from the standard field `workflow_state`.

## Shared timer

Tockery can store a running timer as an open timesheet row. Enable **Einstellungen → Laufenden Timer auf anderen Geräten anzeigen** on each device. Other devices read the draft when the app opens or returns to the foreground, and about every 15 seconds.

- Stop the row in Tockery or in the ERPNext form through **Resume Timer → Complete**.
- Description, project, activity, task and duration can be changed on any device while the timer runs.
- Starting, changing, stopping and discarding need a connection.
- A local timer that is already running is finished locally first.
- A finished shared timer moves into the monthly timesheet on the next sync. Without delete permission on Timesheet it stays in its own.
- If two devices start almost at the same time, the earlier timer wins and the other is discarded. If the starts are more than two minutes apart, Tockery discards nothing and asks you to resolve it in ERPNext.

Timers started independently in ERPNext follow the rules of your instance. The field `custom_tockery_running_user` and the server script from early versions can be removed once all devices are updated.
