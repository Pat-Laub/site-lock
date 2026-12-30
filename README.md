# site-lock

A Quarto extension that puts a whole website behind one password: the pages, and
also the PDFs, images, slides and search index. Only fonts and Quarto's own libraries
are left as they are. The site can stay on GitHub Pages or any other static host.

## Setting it up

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

## Good to know

- `quarto render` locks the site too, so a `docs/` folder is safe to commit.
  Without a password, the render stops with an error.
- `quarto preview` shows the site without a lock, and leaves it that way in the
  output folder. Render again before you commit that folder or use
  `quarto publish --no-render`.
- A readable copy of the last render is kept in `.quarto/site-lock`, which git ignores.
- An edit changes only the locked files it affects. If you commit `docs/`, git keeps
  a whole new copy of each of those and cannot show what changed inside.
  `quarto publish gh-pages` keeps them off your main branch.
- To take the lock off, run `quarto remove Pat-Laub/site-lock`, then `quarto render`
  for the whole project, and publish.
- To change the password, edit `_environment.local` and publish again. Everyone is
  asked for the new one.
- Links to a PDF work from elsewhere, such as Moodle: they ask for the password,
  then open the PDF. Link checkers may call them broken, as the host answers "404"
  until the password is entered.

## What it protects

Files are encrypted with AES-256-GCM, using a key made from the password by 600,000
rounds of PBKDF2. Without the password, a visitor can see how many files there are,
how big they are, and the addresses of the HTML pages, but not the names of other files.
Each login page fetches the files its page starts with while the password is typed, so
a visitor can also see which encrypted files those are.

Fonts and the `site_libs` folder are not encrypted, so that pages appear as fast as
they would without a lock. Quarto fills that folder with libraries such as Bootstrap,
your theme, and the scripts and styles of your extensions, so keep secrets out of those.

Anyone can download the encrypted files and try passwords for as long as they like,
so a short or guessable one gives little protection. Anyone who knows the password can
pass it on, and it cannot be taken back from one person. This suits lecture notes, not
exam papers or marks.

## What it needs from a browser

A service worker decrypts files as the page asks for them. Current versions of Chrome,
Edge, Firefox and Safari have these, but some private windows and browsers built into
other apps do not. Those say that they cannot open the site.

"Save link as" in a browser's menu may save the login page instead of the file. A
normal click, or a link with `download`, saves the file itself.

## Testing

```sh
npm install         # first time
npx playwright install chromium firefox webkit
npm run render      # the demo site, three ways, into build/sites
npm test            # rendering, then chromium, firefox and webkit
```

The demo site's password is in `_environment`.
