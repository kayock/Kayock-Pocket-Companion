@echo off
REM Pocket Companion Android build launcher for Windows.
REM Requires Gradle 8.7 on PATH, or use Android Studio with the project folder.
setlocal
if exist "%~dp0gradle\wrapper\gradle-wrapper.jar" (
  java -classpath "%~dp0gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*
  exit /b %ERRORLEVEL%
)
where gradle >nul 2>nul
if %ERRORLEVEL%==0 (
  gradle -p "%~dp0" %*
  exit /b %ERRORLEVEL%
)
echo Gradle 8.7 was not found. Install Gradle 8.7 or open the android folder in Android Studio.
exit /b 1
