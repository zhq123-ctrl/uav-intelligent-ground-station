@echo off
setlocal

cd /d "%~dp0"

if not exist "app\build.gradle" (
  echo This script must be run from the android-rc2 project folder.
  exit /b 1
)

where java >nul 2>nul
if errorlevel 1 (
  echo Java was not found. Install Android Studio first, then reopen this terminal.
  echo Android Studio includes the JDK needed for APK builds.
  exit /b 1
)

if exist "gradlew.bat" (
  call gradlew.bat assembleDebug
) else (
  where gradle >nul 2>nul
  if errorlevel 1 (
    echo Gradle was not found, and this project does not include a Gradle wrapper yet.
    echo Open this folder in Android Studio once and let Gradle sync finish.
    echo Folder: %CD%
    exit /b 1
  )
  call gradle assembleDebug
)

if errorlevel 1 (
  echo APK build failed.
  exit /b 1
)

echo.
echo APK generated:
echo %CD%\app\build\outputs\apk\debug\app-debug.apk

