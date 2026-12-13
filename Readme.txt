TrackRush v15 for KITAYBALA/Track-Rush
Choose ONE method. The ChatGPT GitHub connection is optional for both.

WINDOWS WITH GIT
Extract the entire ZIP. Double-click Publish.cmd. If Git opens a browser, sign in to GitHub with a user who can push to this repository.
Look for "Confirmed" before closing the window. Running it again is safe.
The script uses Git for Windows and a temporary bare copy. It checks the base, verifies the bundle, pushes one commit to main without force, and checks the resulting commit on GitHub.
It leaves your existing projects and Git settings alone.

BROWSER ONLY
1. Sign in to GitHub and open https://github.com/KITAYBALA/Track-Rush/tree/main
2. Check the most recent commit. Continue only if it is still 74ee8ae. If it has changed, stop and ask for a fresh merge.
3. Open https://github.com/KITAYBALA/Track-Rush/upload/main
4. Open the extracted Upload folder. Select EVERYTHING INSIDE it, including the folders, and drag the selection onto the GitHub upload page.
   Do not drag the Upload folder itself, README, ZIP, bundle or command script.
5. Check for 50 files with paths like client/js/game.js and client/picker/grid.webp.
   If the paths are missing or incomplete, cancel the upload.
6. Enter the commit title "Integrate TrackRush v15" and commit to main. If main requires a pull request, create a branch and open the pull request instead.
A browser upload creates a different commit ID. Keep an eye on the connected Vercel deployment after the commit.

The update retains the existing GitHub deployment files, full-screen controls and save transfer page. No changes to the live database are required by this upload.
