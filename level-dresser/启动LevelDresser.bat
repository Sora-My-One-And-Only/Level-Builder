@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ========================================================
echo   LevelDresser Studio - Three.js 白盒关卡装扮工作台
echo   Web 界面: http://localhost:5174
echo   AI Bridge: http://127.0.0.1:4400
echo ========================================================
npm start
pause
