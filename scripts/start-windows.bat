@echo off
setlocal
echo Starting Hexatom Universal Document Intelligence (Local Private Studio)...
set HOST=127.0.0.1
set PORT=3000
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo Launching server at http://127.0.0.1:3000
call npm run dev
endlocal
