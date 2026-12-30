# site-lock

Put a password on your Quarto website.

![Typing the password, after which the site opens](images/demo.gif)

One password covers the whole site: the pages, and also the PDFs, images, slides and search
index. You can keep using GitHub Pages or any other static host. It suits lecture notes, but
[not exam papers or marks](#what-it-protects).

## Getting started

You need Quarto 1.8 or later, and a website or book project.

1. In the project's folder, add the extension:

   ```sh
   quarto add Pat-Laub/site-lock
   ```

2. Make a file called `_environment.local` there, holding the password:

   ```
   SITE_PASSWORD="four or five random words"
   ```

3. Add a line saying `_environment.local` to `.gitignore`.

4. Publish as usual:

   ```sh
   quarto publish gh-pages
   ```

Then open the site in a private window. You should be asked for the password, or told
that the window cannot open the site. If you see your home page, it is not locked.

**Keep the repository private.** The site is encrypted but its sources are not, and
neither are copies published before it was locked. GitHub Pages needs a paid plan to
publish from a private repository.

## Common questions

**How do I change the password?** Edit `_environment.local` and publish again. Everyone is asked
for the new one.

**How do I take the lock off?** Run `quarto remove Pat-Laub/site-lock`, then `quarto render` for
the whole project, and publish.

**Why is there no lock in `quarto preview`?** It shows the site unlocked so that you can work on it,
and leaves it that way in the output folder. Run `quarto render` before you commit that folder or
use `quarto publish --no-render`.

**Can I commit `docs/`?** Yes, after `quarto render`, which locks it. Without a password, the render
stops with an error. Git keeps a whole new copy of each locked file that an edit affects, and cannot
show what changed inside. `quarto publish gh-pages` keeps them off your main branch.

**Can I link to a PDF from Moodle?** Yes. The link asks for the password, then opens the PDF. Link
checkers may call it broken, as the host answers "404" until the password is entered.

**Is there a readable copy on my computer?** Yes, the last render is kept in `.quarto/site-lock`,
which git ignores.

## What it protects

Without the password, nobody can read your pages or files. **Anyone can still:**

- see how many files there are, how big they are, the addresses of the HTML pages, and which
  encrypted files each page starts with, but not the names of other files
- read the fonts, and the scripts and styles in the `site_libs` folder, which are not encrypted so
  that pages appear quickly. Quarto puts libraries, your theme, and your extensions' scripts and
  styles there, so keep secrets out of those
- download the encrypted files and try passwords for as long as they like, so a short or guessable
  one gives little protection
- pass the password on, if they know it. It cannot be taken back from one person

Files are encrypted with AES-256-GCM, using a key made from the password by 600,000 rounds of PBKDF2.

## Which browsers work

A service worker decrypts files as the page asks for them. Current versions of Chrome,
Edge, Firefox and Safari have these, but some private windows and browsers built into
other apps do not. Those say that they cannot open the site.

"Save link as" in a browser's menu may save the login page instead of the file. A
normal click, or a link with `download`, saves the file itself.

Working on site-lock itself? See [DEVELOPING.md](DEVELOPING.md).
