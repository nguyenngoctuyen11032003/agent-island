@echo off
rem Agent Island CLI. Can Node.js >= 18 (hook cung dung node). Khong dung ELECTRON_RUN_AS_NODE (fuse da tat).
node "%~dp0resources\app.asar.unpacked\dist\main\cli\island.js" %*
exit /b %ERRORLEVEL%
