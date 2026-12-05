---
title: Booking and calendar
description: Connect your calendar so the assistant books appointments into free times, and set up the appointment types callers can book.
topic: calls
order: 2
app: assistant/booking
updated: 2026-12-05
---

Maya offers only times that are free in your calendar and puts each booking straight in. Nothing else in your calendar changes.

## Connect a calendar

Full steps for each service, and how to disconnect, are in [Connect your calendar](connect-calendar.md). In short:

1. Open [Assistant › Booking & calendar](app:assistant/booking).
2. Under **Calendar accounts**, click **Connect** next to your service (or **Add account**).
3. Sign in, or enter the key or app-specific password the page asks for.
4. Choose the calendars Maya books into and save.

## Two ways to book

Maya books either with your own calendars (Google, Microsoft, iCloud or CalDAV) and your own appointment types, or with the event types of one Cal.com or Calendly account. Not both. To switch, use **How Maya books**. Switching takes the other setup off Maya. Events already booked stay where they are.

With Cal.com or Calendly, the tool decides length, free times and buffers, and puts bookings in its own calendars. Turn on the event types you want Maya to offer. Calendly may need a paid plan to book through its API, and an event type should have no required question besides one text question and a phone number.

## Appointment types

Appointment types are the things callers can book, for example "Repair visit, 1 h" at Brightwater Plumbing & Heating.

1. Under **Appointment types**, click **Add type**. You can also click one of the suggested types.
2. Enter a **Name** and a **Length** (15 minutes to 4 hours).
3. Under **Use this type when**, say when it fits, for example "the caller needs a repair visit". Maya picks the type whose condition fits the call.
4. Optionally set **Buffer before** and **Buffer after**: free time kept around the appointment.
5. Under **Can be booked**, choose **During business hours**, **Outside business hours** or **Any time**.
6. Under **Ask for**, tick what else Maya asks before booking: name, phone, email or address. She always asks what the appointment is for.
7. Click **Add**.

Turn a type on or off with its switch. A type with bookings cannot be deleted: it is turned off instead.

## Which calendar gets the booking

Each calendar can have a note saying when it is the right one, for example "the caller needs an emergency visit". A booking goes to the calendar whose note fits, otherwise to the **Default** calendar.

## Good to know

- Without business hours, Maya books Monday to Friday, 8 to 5. On closed days and in vacation mode she books nothing. See [Hours and holidays](hours-and-holidays.md).
- If the calendar takes too long to answer, Maya tells the caller and offers to take a message.
- If access to a calendar was withdrawn, click **Connect again**.

## Related

- [Connect your calendar](connect-calendar.md)
- [Hours and holidays](hours-and-holidays.md)
- [In-call SMS](in-call-sms.md)
- [Making a test call](test-call.md)
