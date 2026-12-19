# Sticker tracker

Put stickers on your household and habit tasks, see how you are doing, and print the same sheets on A4.

![The app in a wide window](docs/desktop.png)

On a phone:

| Stick | Tasks | Stickers | Stats |
|---|---|---|---|
| ![Today's tasks with stickers](docs/stick.png) | ![Editing the task list](docs/tasks.png) | ![Choosing a sticker](docs/stickers.png) | ![Stickers per person](docs/stats.png) |

- **Shared tasks** are compared between two people. **Personal tasks** only show to their owner, and are measured against the plan.
- **Workday tasks** are crossed out on weekends, days off and the bank holidays of your country.
- **Printing** gives A4 landscape sheets with 9 mm circles, for 8 mm stickers.

![A printed sheet](docs/sheet.png)

## Use it
Needs Python 3 and a browser.

```bash
npm start
```

Open http://localhost:8123, then start empty, try the example or import a [task file](example-tasks.txt).

## Your data
Tasks and stickers stay in your browser. Save a backup now and then in **Setup**. The only thing sent out is the country
and year, to look up bank holidays at [date.nager.at](https://date.nager.at).

## Change it
Plain HTML, CSS and JavaScript, no build step. `npm test` runs the checks (Node 20 or newer).

| Where | What |
|---|---|
| `js/app.js`, `js/editor.js` | Screens |
| `js/components.js` | Shared building blocks |
| `js/store.js`, `js/tasks.js` | Saving, counting, the task list |
| `js/dates.js`, `js/holidays.js` | Days, weeks, seasons, days off |
| `js/paper.js` | Printed sheets |
| `tools/` | Draws the pixel font, stickers and icons |

## Licences
| What | Licence |
|---|---|
| Code, pixel font, stickers | [MIT](LICENSE) |
| Icons, mostly from [Tabler Icons](https://tabler.io/icons) | [MIT](licenses/Tabler-Icons-MIT.txt) |
| [Inter](https://rsms.me/inter/) font, on the printed sheets | [SIL Open Font License](licenses/Inter-OFL.txt) |
