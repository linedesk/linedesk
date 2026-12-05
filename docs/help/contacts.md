---
title: Contacts
description: Everyone who calls gets a contact. Add and edit contacts, import a CSV file, merge duplicates, and give the assistant notes about a caller.
topic: inbox
order: 7
app: contacts
updated: 2026-12-05
---

[Contacts](app:contacts) lists everyone who called, with their calls. Every call from a known number attaches to the contact with that number. A new number gets a new contact by itself.

## The list

The list shows each contact's name, company, last call and number of calls. Search with **/**: names, numbers, companies and emails. Click a contact, or press **Enter**, to open it in the side panel. **Esc** closes it.

In the panel, edit the name, company, email, address and note in place. Below are all the contact's calls; click one to open it.

## Add a contact

1. Click **New contact**, or press **N**.
2. Enter a **Name** and a **Phone** number.
3. Add a company, email, address or note under **Details** if you want.
4. Click **Add contact**, or press **Enter**.

If the number is already in Contacts, the app says so.

## Import contacts from a CSV file

1. Click **Import** on the Contacts page.
2. Click **Choose file** and pick a CSV file. Its first row names the columns. **Download an example** gives you a file to fill in.
3. Check what each column is: **Phone**, **Name**, **Company**, **Email**, **Address**, **Note** or **Skip**. Linedesk guesses this from the column names, for example "Mobile", "E-mail" or "Street". Split name columns (first, last) are joined, and so are address columns.
4. Read the preview: how many contacts are new, how many fill empty fields of existing ones, and which rows are left out.
5. Click **Import** and the number of contacts.

Every row needs a phone number. Numbers without a + are read as numbers of your workspace's country. Numbers from other countries need + and the country code. A second number and an extension go into the note.

## Merge duplicates

When two contacts may be one person, by number or email, a line above the list says so. Click **Review**. Or open a contact and choose **Merge with…** in its menu.

1. Under **Merge with**, pick the other contact.
2. Under **Keep**, pick the contact that stays.
3. Click **Merge**.

The calls of the other contact move over. Calls from its number land on the kept contact from now on.

## Notes for the assistant

Write in a contact's **Note** what Maya should know, for example "Gate code 4512". Maya sees the note when this contact calls.

When a caller tells Maya their name, the contact shows **Name from caller · Confirm**. Click **Confirm** once you know the name is right. Maya then tells a caller who gives that name about their earlier calls.

## Delete a contact

Choose **Delete contact…** in the contact's menu, or press **#** in the list. Their calls stay. Press **Z** to undo. If the number calls again, the contact comes back.

## Good to know

- An import never overwrites: a row for an existing contact only fills its empty fields.
- Rows for numbers of deleted contacts are left out of an import.
- A repeated number in the file becomes one contact.
- Files up to 10 MB. Comma, semicolon or tab separated. An Excel file must be saved as "CSV UTF-8" first.
- Block or unblock a contact's number from its menu. See [Spam and blocking](spam-and-blocking.md).

## Related

- [Call details](call-details.md)
- [Spam and blocking](spam-and-blocking.md)
- [The inbox](inbox.md)
