# Movies and Books Ideas

People recommend movies, books and videos to me, and I forget what they were, who recommended them, and where I can
watch or read them. This app keeps the list. I use it in the browser on my laptop, or by chatting with Claude.

What it does, in full, is in [SPEC.md](SPEC.md).

## Install

You need:

- a Mac
- [Node.js](https://nodejs.org) 24 or later
- a free [TMDB](https://www.themoviedb.org) account, to check movie titles and see where to watch them

In Terminal:

1. Get the code:

   ```bash
   git clone https://github.com/daulfn/movies-and-books.git
   cd movies-and-books
   npm install
   ```

2. Save your TMDB key. Ask for one in your [TMDB settings](https://www.themoviedb.org/settings/api), and copy the long
   **API Read Access Token**, not the short API key. Then run this and paste it. It's kept in the macOS Keychain.

   ```bash
   npm run save-tmdb-key
   ```

3. Install the app:

   ```bash
   npm run install-app
   ```

4. Open <http://localhost:5377> and bookmark it. The app starts by itself when you log in.

Where to watch is shown for the United Kingdom, Spain and Bulgaria. For other countries, change `MY_COUNTRIES` in
[src/shared/rules.ts](src/shared/rules.ts) before step 3.

### Chat with Claude about your list (optional)

This needs the Claude desktop app on the same Mac. Claude can then see, change and delete anything on your list. TMDB's
terms don't allow using its data with AI apps, so whether to connect Claude is your decision.

1. In Claude's settings, open **Developer** and click **Edit Config**.
2. Add this to the file. Replace `YOUR-NAME` with your Mac user name, and `/opt/homebrew/bin/node` with what
   `which node` shows in Terminal. If the file already has `mcpServers`, add only the `movies-and-books-ideas` part to it.

   ```json
   {
     "mcpServers": {
       "movies-and-books-ideas": {
         "command": "/opt/homebrew/bin/node",
         "args": [
           "/Users/YOUR-NAME/Library/Application Support/Movies and Books Ideas/App/connector/connector.mjs"
         ]
       }
     }
   }
   ```

3. Quit Claude completely, open it again, and ask "What's next on my list?"

### Your list and its backups

Your list is a file on your Mac, in `~/Library/Application Support/Movies and Books Ideas`. If Google Drive for desktop
is installed, the app makes a backup there once a day. Otherwise the backups stay on your Mac.

| To | Run this in the project folder |
| --- | --- |
| Update the app | `git pull && npm install && npm run install-app` |
| Stop or start it | `npm run stop-app` or `npm run start-app` |
| Restore a backup | `npm run stop-app`, then `npm run restore`, then `npm run start-app` |
| Uninstall it, and keep your list | `npm run uninstall-app` |

## License

[MIT](LICENSE). The TMDB logo belongs to TMDB and isn't covered.

And, unofficially, **Movieware**:

> Do whatever you want with this code. If we ever meet and you think it was worth it, you can take me to the movies.
> I pick the movie. You buy the popcorn.

This part is a joke, not a condition. MIT is the real license. (But I do like popcorn, especially if it's homemade.)
