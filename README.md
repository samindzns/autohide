# Autohide

A Chrome extension for focused work. It hides all of Chrome's bars, the way Windows can auto-hide the taskbar. Touch the top of the screen and your tabs slide down. Move away and they're gone.

## Install

1. Download this repository (**Code > Download ZIP**) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `autohide` folder.

Keep the folder where it is, because Chrome runs the extension from there. Needs Chrome 116 or newer.

To use it on PDFs and other files on your computer, open the extension's **Details** and turn on **Allow access to file URLs**.

## Use

- **See your tabs:** move the mouse to the very top of the screen. You can switch, close or open tabs.
- **Slide between tabs:** press `Ctrl+Shift+.` (`Ctrl` and `>`) for the next tab and `Ctrl+Shift+,` for the previous one. `Ctrl+→` and `Ctrl+←` work too without any setup, except while you are typing, where they still move the cursor, and sometimes in PDFs. Clicking a tab in the top bar switches instantly.
- **Turn it on or off:** press `Alt+Shift+F` or click the extension icon. `F11` also turns it off.

## Good to know

- Chrome doesn't let extensions hide its bars one by one. Autohide puts the window in full screen and shows its own tab bar.
- New tabs, Chrome's settings pages and the Chrome Web Store keep the normal bars, because extensions can't run there.
- Chrome shows its own short "press F11 to exit" message. Extensions can't remove it.

## Permissions

Autohide needs access to all sites so it can notice the mouse at the top of any page, and to your tabs so it can list them. It makes no network requests of its own and collects nothing. For the slide, it keeps pictures of up to 8 recent tabs in memory. They never leave your computer, and they are gone when you turn Autohide off or close Chrome.

## Made by

**Samin Yeaser Nuhas**, brand designer at [MarkApart](https://www.markapart.com/).

- **Website:** [markapart.com](https://www.markapart.com/)
- **Portfolio:** [Case studies](https://www.markapart.com/case-studies)
- **LinkedIn:** [samindzns](https://www.linkedin.com/in/samindzns/)
- **Instagram:** [@samin_dzns](https://www.instagram.com/samin_dzns)
- **Dribbble:** [samin_dzns](https://dribbble.com/samin_dzns)
- **X:** [@saminyesser](https://x.com/saminyesser)
- **Pinterest:** [samin_dzns](https://www.pinterest.com/samin_dzns)
