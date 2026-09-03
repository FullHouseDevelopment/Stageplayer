@echo off
setlocal
cd /d "%~dp0"

where javac >nul 2>&1
if errorlevel 1 (
  echo Es wird ein JDK mit javac gebraucht, nicht nur ein JRE.
  echo JAVA_HOME auf ein JDK setzen, dann dieses Script erneut starten.
  pause
  exit /b 1
)

powershell -NoProfile -File "%~dp0scripts\sync-android-assets.ps1"
if errorlevel 1 exit /b 1

cd /d "%~dp0android"
call gradlew.bat assembleDebug
if errorlevel 1 (
  echo Build fehlgeschlagen.
  pause
  exit /b 1
)

set "APK=%~dp0android\app\build\outputs\apk\debug\app-debug.apk"
if not exist "%APK%" (
  echo APK nicht gefunden: %APK%
  pause
  exit /b 1
)

copy /Y "%APK%" "%~dp0Stageplay.apk" >nul
echo.
echo Fertig: %~dp0Stageplay.apk
pause
