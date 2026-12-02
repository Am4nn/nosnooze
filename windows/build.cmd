@echo off
rem Builds the Windows helper and the launcher with the .NET Framework compiler that ships with Windows.
cd /d "%~dp0"
set CSC="%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
%CSC% /nologo /target:winexe /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll /out:nosnooze-helper.exe Helper.cs || exit /b 1
%CSC% /nologo /target:winexe /optimize+ /win32icon:nosnooze.ico /r:System.Windows.Forms.dll /r:System.Drawing.dll /out:NoSnooze.exe NoSnooze.cs
