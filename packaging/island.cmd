@echo off
rem Agent Island CLI. Can Node.js >= 18 (hook cung dung node). Khong dung ELECTRON_RUN_AS_NODE (fuse da tat).
rem Thieu Node.js: noi ro 2 ngon ngu va thoat 127 thay vi de cmd bao loi kho hieu. Moi lenh tren MOT dong (khong dung khoi nhieu dong) de file LF cua kho van chay.
where node >nul 2>nul || (echo Agent Island: khong tim thay Node.js tren PATH. Cai Node.js 18 tro len roi chay lai. 1>&2 & echo Agent Island: Node.js was not found on PATH. Install Node.js 18 or newer and try again. 1>&2 & exit /b 127)
node "%~dp0resources\app.asar.unpacked\dist\main\cli\island.js" %*
exit /b %ERRORLEVEL%
