# Gallery

Ready profiles and themes that MasterHUB X offers under **New profile > From the gallery** and in the menu of a theme. The program downloads the list and the chosen file only when the gallery is opened, and nothing is sent.

| File | Content |
| --- | --- |
| `index.json` | The list: the file, its name and description in Polish and English |
| `profiles/*.json` | One profile each, saved with **Save to file** in the menu of a profile |
| `themes/*.json` | One theme each, saved with **Save to file** in the menu of a theme |

The files in this folder are written by `node scripts/gallery.mjs`. The tests check that every entry can be opened and that no profile starts a program, a command or a request.

## Sharing your own

1. Save the profile or the theme to a file.
2. Look through the file. A profile may hold addresses, paths, texts and names that belong to you. Remove them.
3. Open an issue in this repository, attach the file, and describe in one sentence what it is for and which modules it needs.

Everything in the gallery is available under the MIT license of the project.
