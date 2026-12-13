@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Publish TrackRush v15
set "REMOTE=https://github.com/KITAYBALA/Track-Rush.git"
set "BASE=74ee8aede9caeaa61ce387e1e00061fc6e268fda"
set "NEW=dbece37800558f2330d7e3dd7e98f620f69d2ea1"
set "BUNDLE=%~dp0TrackRush-v15.bundle"
set "WORK=%TEMP%\TrackRush-v15-%RANDOM%-%RANDOM%"
set "GIT=%ProgramFiles%\Git\cmd\git.exe"
if not exist "%GIT%" set "GIT=%LocalAppData%\Programs\Git\cmd\git.exe"
if not exist "%GIT%" set "GIT=%ProgramFiles(x86)%\Git\cmd\git.exe"
if not exist "%GIT%" for %%I in (git.exe) do set "GIT=%%~$PATH:I"
if not exist "%GIT%" goto noGit
if not exist "%BUNDLE%" goto extract
echo Publishing TrackRush v15 to KITAYBALA/Track-Rush on main.
echo If Git opens GitHub in your browser, sign in there with the account that owns this repo.
echo No force-push or changes to your local projects.
echo.
mkdir "%WORK%" || goto failed
"%GIT%" clone --quiet --bare --single-branch --branch main --no-tags "%REMOTE%" "%WORK%" || goto failed
if not exist "%WORK%\HEAD" goto failed
"%GIT%" -C "%WORK%" rev-parse refs/heads/main > "%WORK%\start.txt" || goto failed
set "CURRENT="
set /p "CURRENT="<"%WORK%\start.txt"
if /i "%CURRENT%"=="%NEW%" goto done
if /i not "%CURRENT%"=="%BASE%" goto changed
"%GIT%" -C "%WORK%" bundle verify "%BUNDLE%" || goto failed
"%GIT%" -C "%WORK%" fetch --quiet --no-tags "%BUNDLE%" refs/heads/main || goto failed
"%GIT%" -C "%WORK%" rev-parse FETCH_HEAD > "%WORK%\release.txt" || goto failed
set "IMPORTED="
set /p "IMPORTED="<"%WORK%\release.txt"
if /i not "%IMPORTED%"=="%NEW%" goto failed
"%GIT%" -C "%WORK%" merge-base --is-ancestor "%BASE%" "%NEW%" || goto failed
"%GIT%" -C "%WORK%" push "%REMOTE%" "%NEW%:refs/heads/main" || goto failed
"%GIT%" -C "%WORK%" ls-remote --exit-code "%REMOTE%" refs/heads/main > "%WORK%\check.txt" || goto failed
findstr /b /i /c:"%NEW%" "%WORK%\check.txt" >nul || goto failed
:done
echo.
echo Confirmed. TrackRush v15 is on GitHub main at dbece37.
echo https://github.com/KITAYBALA/Track-Rush/commit/%NEW%
pause
exit /b 0
:changed
echo The remote branch has changed. No push was attempted.
echo Its latest commit is %CURRENT%. Ask for an updated merge before uploading.
goto stop
:noGit
echo Git for Windows was not found. Follow the browser option in Readme.txt.
goto stop
:extract
echo Extract the entire ZIP before running Publish.cmd.
goto stop
:failed
echo Git could not confirm publication. Read the message above and check GitHub before retrying.
echo Do not send anyone a password or token.
:stop
pause
exit /b 1
