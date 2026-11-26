@echo off
setlocal
echo Running Hexatom Automated Test Suite and Type Check...
call npm test
if errorlevel 1 exit /b 1
call npm run lint
if errorlevel 1 exit /b 1
call npm run build
endlocal
