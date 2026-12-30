# Developing site-lock

Notes for working on the extension itself. To use it, start with the [README](README.md).

## Testing

```sh
npm install         # first time
npx playwright install chromium firefox webkit
npm run render      # the demo site, three ways, into build/sites
npm test            # rendering, then chromium, firefox and webkit
```

The demo site's password is in `_environment`.
