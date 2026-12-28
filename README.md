# Care Circle

> A shared, low-data family care log: who gave which medicine, upcoming appointments, a one-page 'about me' for hospitals, with reminders that confirm back to the family.

Part of the **[Open-Source Arena](https://github.com/tarun-km/opensource-arena)**: free, open-source tools that help disabled people live independently. Read [why this exists](ABOUT.md).

Status: **Build**: a real gap remains, and this project designs and builds the answer.

## MVP (version 0.2, DRAFT)

| Today | Double-dose guard | After two offline phones meet |
|---|---|---|
| ![Today board with 3 of 7 done and the next item](docs/screenshots/1-today.png) | ![A warning that Asha already recorded this medicine](docs/screenshots/2-double-dose-guard.png) | ![A red alert that two people recorded the same dose](docs/screenshots/8-double-dose-after-sync.png) |

| Visits | People | For the person | About me |
|---|---|---|---|
| ![Visits with what to bring and who is going](docs/screenshots/3-visits.png) | ![Cards with faces and names](docs/screenshots/4-people.png) | ![One face, full screen, with a Hear button](docs/screenshots/4b-person-full-screen.png) | ![Hospital page with allergies and how to talk with me](docs/screenshots/5-about-me.png) |

| More | Hindi (DRAFT) | Marathi (DRAFT) | Start |
|---|---|---|---|
| ![WhatsApp summary, medicines and settings](docs/screenshots/6-more.png) | ![Today board in Hindi](docs/screenshots/7-today-hi.png) | ![Today board in Marathi](docs/screenshots/7-today-mr.png) | ![Start screen](docs/screenshots/0-start.png) |

### Run the MVP

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing to install.

```
npm start
```

Open <http://localhost:8080>. For the sample family, press **Look around with sample data** or open
<http://localhost:8080/?demo=1>. To try two "phones" on one computer, start a care circle, press **More → Invite family**,
and open the link in a private window.

```
npm test
```

The browser check drives the app in Chrome and retakes the screenshots:

```
npm install --no-save playwright-core axe-core
node tools/browser-check.mjs
```

**On real phones** the app needs an https address, because browsers allow encryption only there. Run `server.mjs` on a
computer you control, behind something that adds https (Caddy, nginx or a tunnel). Settings: `PORT`, `HOST` (default
`127.0.0.1`) and `DATA_DIR`. The relay has no rate limit, so do not offer it to the public as it is.

### What works

- Today board: medicines, meals and tasks. One tap records who and when. Undo, "not done" with a reason, last 7 days.
- Double-dose guard: same dose, too soon after the last one, or hours too early. It asks; it never decides.
- Sharing by link with no account. Data is encrypted on the phone and the server cannot read it.
- Works offline after the first visit. Two phones that logged the same dose offline both show a red warning later.
- Duty rota. A late item is raised with the next person every 30 minutes.
- Visits: what to bring, who is going, and a calendar file with alarms one day and two hours before.
- Hospital page that prints on one A4 page, people cards with photo and voice, notes, WhatsApp summary, backup file.
- Private carer check-in that never leaves the phone.
- English, Hindi and Marathi, three text sizes, read aloud (if the phone has a voice for that language).

### What is mock or DRAFT

- The sample family, their medicines, phone numbers and faces are invented.
- Hindi and Marathi were machine-written. No native speaker has checked them.
- No clinician has checked the guard, the check-in questions and advice, or the hospital page.

### Known limits

- **Reminders appear only while the app is open.** A web page cannot ring when it is closed. Use the calendar file for visits.
- Everyone with the link can see and change everything. There is no way yet to remove a person's access.
- Data on the phone, and the backup file, are not locked. Use a screen lock.
- All phones are assumed to be in the same time zone.
- If two people edit the same visit or medicine while offline, the later edit wins. Dose entries are never lost this way.

### Not built yet

Android app with real alarms, document folder, medicine stock, QR code for the hospital page, more languages, respite
directory. See the [ranked list](docs/mvp/03-solution.md).

### Testing so far

Automatic tests only: 26 for the rules, encryption and relay, plus the browser check in desktop Chrome at phone sizes
(contrast, labels, touch targets, overflow). **Not tested** with disabled people, families, attendants, a real screen
reader, a real phone, Safari or Firefox.

Working notes: [problem](docs/mvp/01-problem.md), [existing products](docs/mvp/02-landscape.md), [solution](docs/mvp/03-solution.md).
The look follows the spacing, round tiles and single strong accent of the EHR, Veri and Luna case studies by Ron Design Lab;
no images or assets from them are used.

## At a glance

| Metric | Value |
|---|---|
| Problems solved | 10 |
| Highest priority | 100/125 |
| Average severity / reach / feasibility | 4.0 / 4.5 / 4.6 (out of 5) |
| How well existing tools cover it | 2.4/5 on average (lower = bigger gap) |
| People it serves | Dementia, ADHD, Caregivers, Intellectual disability |
| India-specific problems | 2 of 10 |
| Estimated effort for v1 | M (1-3 months) |
| Problems backed by published sources | 4 of 10 (7 citations) |

## Who it is for

A daughter in a joint family in Pune coordinating care for her father with early dementia with two siblings in other cities and a hired attendant, all on mid-range Android phones with WhatsApp as their main app

## The one job it must do flawlessly

Make it hard to double-dose or miss an appointment: one shared 'done today' board everyone updates in one tap

## Version 1

- Shared care board with today's medicines, meals, appointments and tick-off with who/when
- Reminder to the carer on duty with escalation to the next family member if unconfirmed
- Appointment list with reminders and one-tap WhatsApp summary
- 'About me' one-page hospital passport (communication needs, triggers, medicines) as PDF
- People cards (photo, name, relationship, voice note) the person with dementia can open
- Hindi and regional languages, text and icons, offline-first sync

**Also proposed for related problems** (candidates for later versions):

- One-page care profile (needs, medicines, allergies, communication, emergency contacts) as shareable PDF/QR
- Shared appointment calendar with reminders
- Document vault on device with encrypted backup
- Care rota among family members
- Weekly carer wellbeing check-in with private signposting to Tele-MANAS and local services
- Hindi plus 3-4 languages

**Deliberately not in v1:**

- Telehealth
- Cameras or location tracking
- Payments
- Clinical dose advice

## Usability bar (non-negotiable)

- Offline-first, syncs on weak data
- No account needed for secondary carers: join via link/WhatsApp
- Large type, Indian languages
- Privacy: end-to-end encrypted sync, no ads, self-hostable

## How we will know it works

Success is measured with real users, not demos:

- 5 of 8 pilot families still use the board daily after 4 weeks
- Missed or double-dose incidents self-reported down by half in pilot
- A new family member joins and logs a task in under 2 minutes without help

## Why people will use it

WhatsApp groups bury confirmations, and Medisafe/CareZone-style tools are single-user, English-first or US-centred; this is built for several relatives plus an attendant.

## What exists today, and the gap

| Problem | Best existing solution | Covers it | What is still missing |
|---|---|---:|---|
| COG-055 Caregiver coordination across family | WhatsApp groups, Lotsa Helping Hands (US) | 2/5 | Shared family care board in Indian languages |
| COG-056 Dementia care by joint families in India | ARDSI day-care, helplines, training workshops | 2/5 | Coordination across joint family and attendants |
| COG-059 Forgetting appointments and no-shows | Google Calendar, clinic SMS, Apple Reminders | 3/5 | Carer-confirmed appointment reminders for people who cannot self-manage |
| XCT-007 Safe care handover and care-profile card | Paper cards; Medical ID on Android/iOS (limited fields); Caring Village (English, paid) | 2/5 | No simple shareable care-profile card in Indian languages |
| XCT-037 Caregiver burnout detection and respite finder | Caring Village, Zarit burden scale on paper; Tele-MANAS (14416) for mental health | 2/5 | No local-language carer check-in with signposting |
| XCT-081 Caregiver paperwork and appointment burden | WhatsApp, paper folders; Caring Village (English) | 2/5 | No private offline carer vault |
| COG-064 Understanding and avoiding hospital stays for cognitive impairment | Hospital passports (UK), My Health Passport | 2/5 | India-ready 'about me' one-pager |
| COG-104 Recognising names and relationships (dementia) | Photo albums, memory books | 3/5 | Voice-tagged people cards |
| COG-080 Medication errors in shared supervision | Medication administration records, nursing apps | 3/5 | Simple shared dose log for family and attendant |
| COG-082 Remote caregiving from afar | Care cameras, video calls, GPS, WhatsApp | 3/5 | One place for a remote carer to see status |

We only build where a real gap remains. If you know a free, working solution we missed, please open an issue: we would rather point people to it than duplicate it.

## Problems this project solves

Each row is also an open issue you can pick up.

| ID | Problem | Group | Severity | Reach | Feasibility | Priority | Existing solution covers it | Verdict |
|---|---|---|---:|---:|---:|---:|---:|---|
| [COG-055](docs/problems/COG-055.md) | Caregiver coordination across family | Dementia | 4/5 | 5/5 | 5/5 | **100**/125 | 2/5 | Build |
| [COG-056](docs/problems/COG-056.md) | Dementia care by joint families in India | Dementia | 4/5 | 5/5 | 5/5 | **100**/125 | 2/5 | Build |
| [COG-059](docs/problems/COG-059.md) | Forgetting appointments and no-shows | ADHD | 4/5 | 5/5 | 5/5 | **100**/125 | 3/5 | Build |
| [XCT-007](docs/problems/XCT-007.md) | Safe care handover and care-profile card | Caregivers | 4/5 | 5/5 | 5/5 | **100**/125 | 2/5 | Build |
| [XCT-037](docs/problems/XCT-037.md) | Caregiver burnout detection and respite finder | Caregivers | 5/5 | 5/5 | 4/5 | **100**/125 | 2/5 | Build |
| [XCT-081](docs/problems/XCT-081.md) | Caregiver paperwork and appointment burden | Caregivers | 4/5 | 5/5 | 5/5 | **100**/125 | 2/5 | Build |
| [COG-064](docs/problems/COG-064.md) | Understanding and avoiding hospital stays for cognitive impairment | Intellectual disability | 4/5 | 4/5 | 5/5 | **80**/125 | 2/5 | Build |
| [COG-104](docs/problems/COG-104.md) | Recognising names and relationships (dementia) | Dementia | 3/5 | 4/5 | 5/5 | **60**/125 | 3/5 | Build |
| [COG-080](docs/problems/COG-080.md) | Medication errors in shared supervision | Intellectual disability | 4/5 | 3/5 | 4/5 | **48**/125 | 3/5 | Build |
| [COG-082](docs/problems/COG-082.md) | Remote caregiving from afar | Dementia | 4/5 | 4/5 | 3/5 | **48**/125 | 3/5 | Build |

Scores are 1 to 5 and are researcher judgements, not measurements. Priority = severity x reach x feasibility (max 125).

## How it reaches people

ARDSI chapters, memory clinics, geriatric OPDs, caregiver support groups; Play Store and F-Droid.

## Technical direction

Flutter or Kotlin app; local-first sync with CRDT (e.g. Automerge) or Matrix/ntfy transport; SQLite; FCM/UnifiedPush alerts.

**Builds on or contributes to:**

- Automerge
- ntfy
- Flutter
- Syncthing
- ZXing
- Android Calendar provider

## Risks

Competes with the WhatsApp habit; clinical liability perception; keeping multi-user sync simple.

## Validate with

Dementia caregivers via ARDSI and memory clinics, geriatric nurses, home-care agencies

## Citations

1. <https://www.who.int/news-room/fact-sheets/detail/dementia>
2. <https://www.sense.org.uk/press-releases/research/family-carers-of-disabled-people-struggle-to-get-a-break-leaving-many-burnt-out-new-research-reveals/>
3. <https://ici.umn.edu/news/squeezed-caregivers-report-less-help-more-stress>
4. <https://www.newslaundry.com/amp/story/2025%2F07%2F28%2Findias-dementia-emergency-9-million-cases-set-to-double-by-2036-but-systems-unprepared>
5. <https://ruralindiaonline.org/hi/library/resource/dementia-in-india-2020/>
6. <https://england.nhs.uk/blog/a-patient-passport-thats-all-about-me>
7. <https://www.camden.gov.uk/documents/d/guest/hospital_passport_2024>

Market context for assistive technology (prices, market sizes, WHO access figures) is in the hub: [market-context.md](https://github.com/tarun-km/opensource-arena/blob/main/research/market-context.md).

## Contributing

Everyone is welcome: fork this repo, create your own branch, and send a pull request. I am open to changes to anything here, including the scope and the design, as long as it serves the people this is for. If you live with the disability this project serves, your feedback matters most. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

## Disclaimer

This project is at the research and design stage. The problem statements were researched with AI-assisted web research; unsourced entries and verdicts about existing tools are researcher judgement and may be wrong. It is not a medical device or an emergency service, and nothing here should be relied on for health or safety until it has been tested with real users and qualified professionals. Product names mentioned belong to their owners. Full disclaimer: [ABOUT.md](ABOUT.md#disclaimer-these-projects-belong-to-everyone).

## Licence

[MIT](LICENSE). Free for everyone, forever.
