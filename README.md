# Habit & cleaning sheets

One shared list of habit and cleaning tasks, printed as A4 sheets with 9 mm circles for 8 mm stickers.

**Open it: https://sticker-tracker-37429.web.app**

![Editing the tasks of a page](docs/editor.jpg)

[First time](#first-time) · [Change the tasks](#change-the-tasks) · [Print the sheets](#print-the-sheets) ·
[If something looks wrong](#if-something-looks-wrong) · [Your data](#your-data) · [Behind the scenes](#behind-the-scenes)

## First time
You need a Google account that has been given access, and the shared password. Do this once on each phone or computer.

| 1. Open the app | 2. Sign in | 3. Type the password | 4. Done |
|---|---|---|---|
| ![The start screen](docs/phone-start.jpg) | ![Setup, with the sign-in button](docs/phone-sign-in.jpg) | ![Typing the shared password](docs/phone-password.jpg) | ![A page of tasks](docs/phone-tasks.jpg) |
| Press **Sign in to a shared list**. | Press **Sign in with Google** and pick your account. | Type the password you both use and press **Open**. | The top bar says **Shared**: you both see the same list. |

## Find your way around
On a computer the pages are on the left. On a phone they are behind the **Menu** button.

<img src="docs/phone-menu.jpg" width="260" alt="The menu on a phone">

- **Daily, Weekly, Monthly, Seasonal**: the pages of tasks. The number is how many tasks a page has.
- **Print**: the sheets, ready to print.
- **Task file**: the whole list as one text, for big changes.
- **Setup**: signing in, the country for bank holidays, the start date, and saving a copy.

The buttons under a page's name jump to the first page of each kind.

## Change the tasks
Open a page and change it right there. There is no save button: changes are kept and shared as you make them.

Everything is in the task's row. With a mouse, point at the row; on a phone or tablet, tap the task first.

<img src="docs/phone-details.jpg" width="260" alt="A chosen task on a phone">

| To | Do this |
|---|---|
| Rename a task | Click its name and type; **Enter** goes to the next name |
| Add a small note, like a time or an amount | **Add a note**, next to the name |
| Change its picture | Click the picture, or the dashed box if it has none |
| Choose its days (daily pages) | Click the letters **M T W T F S S**; the other days are crossed out on paper |
| Do it more than once | **+** and **−** set one to three circles |
| Change the order, or move it to another group | Drag it by the dots, also into another group on the page. **•••** has the same, and every group |
| Remove it | The bin |
| Add tasks | Type in **Add task**, under each group, and press **Enter** after each one |
| Take back a mistake | **Undo**, at the top |

**Details** shows everything about the chosen task at once: at the right on a wide screen, at the bottom on a smaller
one. The list stays usable next to it. Open it with **Details** at the top, or **••• → All details** on a phone, and
close it with **✕** or **Esc**.

On a keyboard, **Alt + ↑ / ↓** moves the task you are in.

![Choosing a picture for a task](docs/picture.jpg)

## Print the sheets
![The sheets for a month](docs/print.jpg)

1. Open **Print** and pick the month.
2. Untick the sets you don't need.
3. Press **Print** for all of them, or **Save as PDF** next to a set to keep that one as a file.
4. In the print window choose **A4, landscape, 100% / Actual size**, never “Fit to page”, or the circles get too small.
5. Daily sheets have days 1–16 on the front and 17–end on the back: print them on both sides, **flip on short edge**.
   Late in the month, **Daily sheets from the 17th only** leaves out the front. The other sheets are one-sided.

Weekly sheets last 15 weeks, monthly and seasonal ones a year, so those don't need printing every month. Then put a
sticker on a circle each time a task is done.

Crossed-out circles are days off: days a task is not on, and for workday tasks also weekends and bank holidays.

## If something looks wrong
| You see | What to do |
|---|---|
| The list is empty | Sign in on this device: **Setup → Sign in with Google** |
| “This Google account has no access” | You picked another account. Sign in with the one that was given access |
| “The browser blocked the sign-in window” | Allow pop-ups for this site and try again |
| “Changed on both devices” | You both changed the list at once. **Use theirs** takes the other list, **Keep mine** replaces it with yours |
| “Saved on this device only” | It isn't shared right now; nothing is lost. Check the internet, then sign in again in **Setup** |
| Sheets come out too small | Print again at 100% / Actual size |

## Your data
- **Private**: the list is locked with your shared password before it leaves the device, and stored in a Firebase
  Realtime Database that only lets in the accounts given access.
- **The password can't be recovered or changed later.** Keep it somewhere safe.
- **Save a copy** of the list now and then in **Setup**.
- **Always use the same address.** The list is kept for that address only, so the app starts empty anywhere else. Nothing
  else is published there, as any page on the same site could read what the browser keeps for it.
- Bank holidays are looked up at [date.nager.at](https://date.nager.at), which only gets the country and the year.

## Behind the scenes
Plain HTML, CSS and JavaScript, no build step.

| To | Run |
|---|---|
| Open it on this computer, at http://localhost:8123 (Python 3) | `npm start` |
| Check the logic (Node 20 or newer) | `npm test` |
| Check the database rules and both apps' syncing in the Firebase emulator (Java 21, after `npm install`) | `npm run test:rules` |

| Where | What |
|---|---|
| `paper/app.js` | Screens |
| `paper/tasks.js` | Reading and writing the task file, pages and print sets |
| `paper/sheets.js`, `paper/print.css` | Printed sheets, always black on white |
| `paper/style.css`, `paper/icons.svg` | The look of the app and its own icons |
| `paper/sync.js` | Sharing the list (uses `demo/js/crypto.js` and `demo/js/firebase.js`) |
| [`example-tasks.txt`](example-tasks.txt) | An example list, which also explains how the task file is written |
| `firebase/` | Database rules and their checks |
| `firebase.json`, `.github/workflows/deploy.yml` | Putting the app online |

### Put it online
Every push to `main` runs the checks and puts the app on Firebase Hosting (free plan). `npm run site` picks what goes
online, from committed files only: a new file or folder outside `paper/` and `demo/` has to be added there. Browsers
check for a new version of every file each time the app opens, so old and new ones don't get mixed.

The database rules never go along: paste them into the Firebase console by hand, with the real emails.

GitHub signs in to Google [without a stored key](https://github.com/google-github-actions/auth#indirect-wif), with an
account that can only change Hosting.

### Your own copy
1. Put your Firebase project in `demo/js/firebase.js` and in the security policy of both `index.html` files.
2. Turn on Google sign-in and add your site to the authorised domains.
3. Use [`firebase/database.rules.json`](firebase/database.rules.json) as the database rules, with your two emails in
   place of the examples.
4. Set up the key-free sign-in in your project, and change the names in `firebase.json` and `deploy.yml`.

### Sticker tracker (demo)
<details>
<summary>The earlier app, kept as a demo</summary>

The earlier app, at [/demo/](https://sticker-tracker-37429.web.app/demo/). Put stickers on your household and habit tasks, see how you are doing, and print the same sheets on A4.

![The app in a wide window](docs/desktop.png)

On a phone:

| Stick | Tasks | Stickers | Stats |
|---|---|---|---|
| ![Today's tasks with stickers](docs/stick.png) | ![Editing the task list](docs/tasks.png) | ![Choosing a sticker](docs/stickers.png) | ![Stickers per person](docs/stats.png) |

- **Shared tasks** are compared between two people. **Personal tasks** only show to their owner, and are measured against the plan.
- **Workday tasks** are crossed out on weekends, days off and the bank holidays of your country.
- **Printing** gives A4 landscape sheets in the same pixel look, with 9 mm circles for 8 mm stickers.

![A printed sheet](docs/sheet.png)

| Where | What |
|---|---|
| `demo/js/app.js`, `demo/js/editor.js` | Screens |
| `demo/js/components.js` | Shared building blocks |
| `demo/js/store.js`, `demo/js/tasks.js` | Saving, counting, the task list |
| `demo/js/sync.js`, `demo/js/crypto.js`, `demo/js/firebase.js` | Syncing, locking, Google sign-in |
| `demo/js/dates.js`, `demo/js/holidays.js` | Days, weeks, seasons, days off |
| `demo/js/paper.js` | Printed sheets |
| `demo/tools/` | Draws the pixel font, stickers and icons |

</details>

## Licences
| What | Licence |
|---|---|
| Code, pixel font, stickers | [MIT](LICENSE) |
| Icons, mostly from [Tabler Icons](https://tabler.io/icons) | [MIT](licenses/Tabler-Icons-MIT.txt) |
| [Inter](https://rsms.me/inter/) font, for letters the pixel font lacks | [SIL Open Font License](licenses/Inter-OFL.txt) |
