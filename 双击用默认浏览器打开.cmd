@echo off
for /f "delims=" %%F in ('dir /b /a-d "%~dp0*.html" ^| findstr /v /c:"index.html"') do start "" "%~dp0%%F"
