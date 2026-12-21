# Installing PDF2Fax

Download the file for your computer from the [releases page](https://github.com/valentin-schwind/fritzbox-pdf2fax/releases) (under "Assets").
Only download PDF2Fax from there.

PDF2Fax is a free project and is not signed with a paid developer certificate. Windows and macOS therefore warn you the first time you open it.
The warning means "we don't know the publisher", not "we found a virus". The steps below get you past it, and you only need them once per download.

## Windows

1. Download **PDF2Fax-Windows-Setup.exe**. If the browser says the file isn't commonly downloaded, choose **Keep**.
2. Double-click the file. A blue window says "Windows protected your PC".
3. Click **More info**, then **Run anyway**.

PDF2Fax installs without administrator rights, starts by itself and appears in the Start menu.

**PDF2Fax-Windows-Portable.exe** is the same app without installation, for example for a USB stick. It takes a little longer to start.

If there is no "Run anyway" button, the PC is managed by a company, or *Smart App Control* is on in Windows Security. Both block unsigned apps completely.

## macOS

1. Download **PDF2Fax-macOS.dmg**, open it and drag **PDF2Fax** into **Applications**.
2. Open PDF2Fax. macOS says that Apple could not verify the app. Click **Done** (not "Move to Trash").
3. Open **System Settings › Privacy & Security** and scroll down to **Security**.
4. Click **Open Anyway** next to PDF2Fax and confirm with your password. The button is there for about an hour after step 2.

The same file works on Macs with Apple silicon and with Intel processors. After an update, macOS may ask for these steps again,
and it may ask whether PDF2Fax can use the saved FRITZ!Box password from your keychain.

## Linux

**Ubuntu, Debian, Linux Mint:** download **PDF2Fax-Linux.deb** and open it with the software installer, or run:

```bash
sudo apt install ./PDF2Fax-Linux.deb
```

**Other distributions:** download **PDF2Fax-Linux.AppImage**, allow it to run (file manager: *Properties › Executable as program*) and double-click it.

The Linux files are for 64-bit Intel/AMD computers.
