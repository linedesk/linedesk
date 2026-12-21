package ai.linedesk.prototype.demo

/** Demo data only: Brightwater Plumbing & Heating, Portland. Assistant Maya, owner Mike Brennan. */

enum class View { NeedsYou, Handled, Spam }

data class Line(val assistant: Boolean, val text: String, val at: String)

data class Call(
    val id: String,
    val caller: String,
    val number: String,
    val issue: String,
    val summary: String,
    val nextStep: String,
    val time: String,
    val day: String,
    val duration: String,
    val view: View,
    val urgent: Boolean = false,
    val unread: Boolean = false,
    val live: Boolean = false,
    val outcome: String? = null,
    val calls: Int = 1,
    val address: String? = null,
)

data class Contact(
    val name: String,
    val kind: String,
    val detail: String,
    val lastCall: String,
    val calls: Int,
    val phone: String,
)

object Demo {
    const val business = "Brightwater Plumbing & Heating"
    const val city = "Portland, OR"
    const val assistant = "Maya"
    const val owner = "Mike Brennan"
    const val ownerEmail = "mike@brightwater.example"
    const val number = "+1 503 555 0100"

    val sarah = Call(
        id = "sarah",
        caller = "Sarah Whitfield",
        number = "+1 503 555 0143",
        issue = "Burst pipe in the basement",
        summary = "A pipe burst in Sarah's basement and water is coming through the ceiling. She shut off the main valve. Maya flagged it urgent and said Mike will call back within 15 minutes.",
        nextStep = "Call back now and send a tech today",
        time = "9:41 AM",
        day = "Today",
        duration = "2:48",
        view = View.NeedsYou,
        urgent = true,
        unread = true,
        address = "1418 SE Belmont St",
    )

    val live = Call(
        id = "live",
        caller = "+1 971 555 0168",
        number = "+1 971 555 0168",
        issue = "Maya is on the call",
        summary = "Asking about a leaking kitchen faucet.",
        nextStep = "",
        time = "Now",
        day = "Today",
        duration = "0:37",
        view = View.NeedsYou,
        live = true,
    )

    val linda = Call(
        id = "linda",
        caller = "Linda Park",
        number = "+1 503 555 0122",
        issue = "Move Thursday's drain cleaning",
        summary = "Linda called three times this morning. She wants Thursday's drain cleaning moved to an earlier day and asked to talk to Mike himself.",
        nextStep = "Call back, she asked for Mike",
        time = "9:12 AM",
        day = "Today",
        duration = "1:05",
        view = View.NeedsYou,
        unread = true,
        calls = 3,
    )

    val priya = Call(
        id = "priya",
        caller = "Priya Raman",
        number = "+1 503 555 0187",
        issue = "Quote for a tankless water heater",
        summary = "Priya wants to replace a 15-year-old 50-gallon tank with a tankless unit. She asked for a written quote by email and is free after 4 PM.",
        nextStep = "Send a quote by email",
        time = "8:30 AM",
        day = "Today",
        duration = "3:21",
        view = View.NeedsYou,
    )

    val daniel = Call(
        id = "daniel",
        caller = "Daniel Okafor",
        number = "+1 971 555 0127",
        issue = "No hot water",
        summary = "The water heater pilot keeps going out. Maya booked a repair visit and texted a confirmation.",
        nextStep = "",
        time = "4:52 PM",
        day = "Yesterday",
        duration = "2:02",
        view = View.Handled,
        outcome = "Booked Thu 9:00 AM",
    )

    val ferguson = Call(
        id = "ferguson",
        caller = "Ferguson Supply",
        number = "+1 503 555 0150",
        issue = "Special-order part arrives Wednesday",
        summary = "The water heater part for the Okafor job arrives Wednesday at the Clackamas branch.",
        nextStep = "",
        time = "3:15 PM",
        day = "Yesterday",
        duration = "0:44",
        view = View.Handled,
        outcome = "Message taken",
    )

    val marcus = Call(
        id = "marcus",
        caller = "Marcus Lee",
        number = "+1 503 555 0164",
        issue = "Yearly boiler service",
        summary = "Maya booked the yearly boiler service.",
        nextStep = "",
        time = "11:20 AM",
        day = "Yesterday",
        duration = "1:37",
        view = View.Handled,
        outcome = "Booked Mon 8:00 AM",
    )

    val ellen = Call(
        id = "ellen",
        caller = "Ellen Moore",
        number = "+1 503 555 0109",
        issue = "Open on Saturday?",
        summary = "Maya gave the Saturday hours (8 AM to noon, emergencies all day).",
        nextStep = "",
        time = "10:03 AM",
        day = "Yesterday",
        duration = "0:31",
        view = View.Handled,
        outcome = "Answered",
    )

    val spam1 = Call(
        id = "spam1",
        caller = "+1 888 555 0199",
        number = "+1 888 555 0199",
        issue = "Extended car warranty",
        summary = "Recorded sales message. Maya ended the call.",
        nextStep = "",
        time = "8:02 AM",
        day = "Today",
        duration = "0:12",
        view = View.Spam,
    )

    val spam2 = Call(
        id = "spam2",
        caller = "+1 855 555 0177",
        number = "+1 855 555 0177",
        issue = "\"Verify your business listing\"",
        summary = "Robocall about a business listing. Maya ended the call.",
        nextStep = "",
        time = "6:48 PM",
        day = "Yesterday",
        duration = "0:09",
        view = View.Spam,
    )

    val calls = listOf(live, sarah, linda, priya, daniel, ferguson, marcus, ellen, spam1, spam2)

    fun calls(view: View) = calls.filter { it.view == view }

    val counts = mapOf(View.NeedsYou to 3, View.Handled to 12, View.Spam to 2)

    val transcript = listOf(
        Line(true, "Thanks for calling Brightwater Plumbing & Heating, this is Maya. How can I help?", "0:00"),
        Line(false, "Hi, a pipe just burst in our basement. Water is coming through the ceiling.", "0:06"),
        Line(true, "I'm sorry. Do you know where the main shut-off valve is? Turning it off stops the water.", "0:14"),
        Line(false, "Yes, my husband just turned it off.", "0:25"),
        Line(true, "Good. I've marked this urgent. Mike will call you back within 15 minutes on this number.", "0:31"),
        Line(false, "Thank you. The address is 1418 Southeast Belmont.", "0:42"),
    )

    val contacts = listOf(
        Contact("Daniel Okafor", "Customer", "Water heater · visit Thu 9:00 AM", "Yesterday", 4, "+1 971 555 0127"),
        Contact("Ellen Moore", "Customer", "Bathroom remodel", "Yesterday", 2, "+1 503 555 0109"),
        Contact("Ferguson Supply", "Supplier", "Clackamas branch", "Yesterday", 9, "+1 503 555 0150"),
        Contact("Linda Park", "Customer", "Drain cleaning · Thu 1:00 PM", "Today", 7, "+1 503 555 0122"),
        Contact("Marcus Lee", "Customer", "Boiler service · Mon 8:00 AM", "Yesterday", 3, "+1 503 555 0164"),
        Contact("Maria Gonzalez", "Customer", "Water heater", "Mon", 1, "+1 503 555 0181"),
        Contact("Priya Raman", "Lead", "Tankless water heater quote", "Today", 1, "+1 503 555 0187"),
        Contact("Sarah Whitfield", "New", "Burst pipe · 1418 SE Belmont St", "Today", 1, "+1 503 555 0143"),
    )
}

fun initials(name: String): String {
    if (name.startsWith("+")) return "#"
    return name.split(" ").filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }
}
