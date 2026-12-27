# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.4.0] - 2026-12-27

### Added
- Accounts can be put in your own order. Press and hold an account and drag it, or use "Change order" in the "⋯" menu, where a tap also offers to move it up, down, to the start or to the end. The same order is used wherever an account is picked, and it syncs to your other devices.
- Categories can be put in order the same way: on the Categories page, on the Budget page, and subcategories in their category's details. Categories and Budget share one order, and it is the same for the whole family.

### Changed
- The round "+" adds an operation on every main page, in one tap: on Accounts and Categories too, where it used to add an account or a category, and on Budget and Overview, which had no button.
- A new "⋯" button next to it holds the page's other actions: a new account or category, "Change order", filters and merging operations. A receipt's photo can be taken, chosen or pasted from there on any page but Overview, each in one tap instead of through a window that asked which.
- The camera for receipts has a gallery button, and the app icon's "Scan receipt" shortcut opens the camera at once.
- The Operations page has more room for the list: the filter and merge buttons moved to that menu, and the row above the list appears only when something is filtered. Tap the filter count there to change the filters.
- While you pick operations to merge, Cancel is at the bottom next to Merge, with the reason above them when the chosen ones can't be merged. The Back button and Esc end it too.
- A new operation, a recurring one or a receipt starts on your first regular account, even if a savings account or a loan comes before it.

### Fixed
- The last item of a list no longer ends up under the round buttons.
- The camera no longer stays on when its window is closed before the browser has been allowed to use it.
- In Arabic, the text of menu and picker options is next to its icon.
- On a computer, icons in a window no longer jump by a pixel when it finishes opening.
- Importing a backup keeps the order of the accounts, and importing your part of a family backup keeps the order of the categories.
- The filter on the Operations page shows new and renamed categories at once, without reopening the page, and lists expense categories before income ones.

## [1.3.0] - 2026-12-27

### Added
- An exchange can have several amounts on one side, such as $500 and ₴4,000 given for a single €550. Start it with "Exchange in several amounts" in a new transfer, or with "Exchange" in a saved one. The single amount is divided between the others at the day's rate, and any share can be corrected by hand. Balances stay exact, and nothing counts as an expense or an income.
- An exchange has its own card in the operations list, with the difference from the day's rate. Removing an amount from it keeps the transfer, and deleting the whole exchange can be undone.
- Transfers that are already saved can be merged into an exchange when they share an account and a day.

### Changed
- "Merge into receipt" is now "Merge transactions": transfers alone become an exchange, and anything with a purchase becomes a receipt.

## [1.2.2] - 2026-12-21

### Fixed
- Long receipts, such as a screenshot of a receipt from a store's app, are read correctly. The whole receipt was shrunk into one picture, where its text became too small to read and some amounts were misread. A long receipt is now sent in parts, cut between its lines. This needs server version 1.0.2; an older server reads it the old way.
- When Gemini is overloaded, a failed receipt scan says so, instead of asking for another photo. The server now keeps trying for up to 90 seconds before giving up.
- A failed receipt scan no longer shows the server as offline in the sync status.
- A receipt scan that took too long, or couldn't reach the server, says so, instead of asking for another photo.
- Every way Gemini can fail a receipt scan has a message of its own: the server has no Gemini key or Google rejected it, the server can't reach Gemini, the models it uses are gone and it needs an update, or Gemini's answer was empty or garbled. Problems only the server's administrator can fix say so. Before, most of these asked for another photo.

## [1.2.1] - 2026-12-21

### Fixed
- Receipt scans no longer fail when recognition takes more than a minute on a server run from the Docker image. Its proxy also accepts large receipt photos and family backups now.

### Changed
- A receipt scan that gets no answer stops after 2 minutes instead of 5. The server now answers within 90 seconds.

## [1.2.0] - 2026-12-13

### Added
- A deleted operation can be brought back: "Undo" stays on screen for 5 seconds before the operation is really deleted.
- A long press, or a right-click, on an operation opens its actions: edit, duplicate, open the receipt, select, delete.
- After saving, the operations list scrolls to the operation and highlights it. An operation saved in another period shows a "Go to" button instead. A search result opens the operation in the list.
- Bottom sheets and the period swipe follow the finger and spring back when let go. Haptic feedback, with a switch in Settings. Animations respect the system's "reduce motion" setting.
- Budgets: the fill animates, a pace line shows where spending should be by today, "Ahead of plan" when it is below that, and a notice when a budget is exceeded.
- App shortcuts on the home screen icon: new expense, new income, scan a receipt.

### Changed
- The base currency picker shows each currency's rate and the date of the rates.
- In "All" mode, accounts are grouped by family member.

## [1.1.1] - 2026-12-13

### Fixed
- Dates no longer move back a day when saved in time zones west of Greenwich.
- Restoring a backup checks the whole file first, downloads the data it is about to replace, and either restores everything or nothing. Large backups are imported much faster.
- A recurring operation is booked once, even when two devices book it. Due operations are also booked when you come back to the app, not only when it starts.
- An amount whose exchange rate is missing is no longer counted 1:1: totals that include one are marked with "≈". Rounding no longer shows "-0" or loses a cent.
- Tapping "Save" or "Confirm" twice no longer saves twice, and a failed save says so. A receipt scan can be cancelled, and a late scan result no longer lands in another receipt.
- The app no longer hangs on the splash screen when loading fails. A server that can't be reached gets a "Try again" screen instead of the server setup. Changes not yet sent to the server are kept when connecting to one.
- Security: stricter browser security headers, a new server must use https unless it runs on the same machine or has a `.local` name, CSV exports that spreadsheets can't run as formulas, and signing out clears the data stored on the device.
- Pinch zoom works again, and focusing a field no longer zooms the page on iPhone. Pop-ups close with Esc and with the Back button.
- CSV export uses the decimal and list separators of the app's language.
- The sync window is translated into all 21 languages.

## [1.1.0] - 2026-12-12

### Added
- A budget can be set in any currency, the category's own by default, and is then measured exactly in that currency ("€500 budget, €380 spent").

### Changed
- In the operation form, picking another account keeps the category amount and converts only what the account is charged. Switching between expense, income and transfer keeps what was picked for each, so switching back restores it.
- Typing over a prefilled amount starts a new number instead of adding digits to it. A second amount entered in another currency comes back when that currency is picked again.

## [1.0.0] - 2026-12-09

The first tagged version of the TooMoney web app.

### Added
- An offline-first family finance tracker, installable as a PWA: accounts, categories with subcategories, tags, transactions and transfers, recurring templates, budgets and savings goals, and receipts. Everything is stored on the device and synced with the server when online. A device can also work without a server.
- Family profiles: each member keeps their own accounts and operations, and "View as" shows another member (read-only) or the whole family. Swipe the header avatar to switch.
- Amounts in any currency, converted at the day's rate when shown. Transfers between accounts in different currencies, and operations whose category is in another currency than the account.
- Receipt scans: the lines are grouped into operations by category, and a category the scan suggests can be created on the spot. A receipt can be in another currency than the paying account, with its printed total and the amount the account was actually charged. Change given back to another account and parts paid from other accounts are kept in the receipt.
- Statistics by category, compared with the previous calendar period.
- Icons from Material Design Icons and Simple Icons brand logos, searched in all 21 languages of the app.
- Backup export and import.
- A Docker/nginx image that serves the app and proxies `/api` to the backend.
