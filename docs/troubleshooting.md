# When something does not work

Most problems come from one of three things: another program that controls the modules, a loose contact between a module and the base, or a module that has stopped answering.

## No module reacts

1. Close the Cooler Master software and every other program that controls the modules, also next to the clock. Only one program can do it at a time.
2. Choose **Connect hardware** in MasterHUB X.
3. Connect the base directly to the computer and not through a USB hub.

## One module is missing or does not react

1. Click the state of the hardware in the upper right corner. The list shows what the application knows about each module.
2. Take the module off the base, wait a few seconds and put it back so that it lies flat.

Modules can be taken off and put back while the application is running.

## The keys go dark for a moment

If Windows plays the sound of a disconnected device at the same time, the module has lost contact with the base. Take it off and put it back firmly. If it keeps happening with the module in place, [report it](#still-does-not-work).

## The modules are dark although the application is running

They may be resting. The modules go dark when nobody uses the computer or when it is locked, if this is turned on in **Settings**. Touching a module or the mouse wakes them.

## The application does not start with Windows

Check **Start with Windows** in **Settings**. Version 0.33.0 and older lose this setting when a new version is installed from a downloaded file and the installer removes the previous version first. Turn it on again. An update from inside the application keeps it.

Version 0.35.0 and newer start from Task Scheduler, about 2 seconds after signing in. Look for the task in the folder `MasterHUB X` of Task Scheduler and check that it is turned on. Older versions wait in the list of startup programs, where Windows starts one program after another, so it can take a minute or more. The application starts without a window, as an icon next to the clock.

## A key does nothing in one program

Windows does not deliver simulated keys to programs that run as administrator. Start that program without administrator rights.

## The brightness or the input of the monitor does not change

The monitor has to support DDC/CI, and it has to be turned on in the menu of the monitor. Some adapters and docking stations do not pass it on.

## A window on a key has no picture

Windows gives no picture of a minimized window and of protected content, for example of some films.

## A tab of the browser has no live picture

The browser draws only the tab in front. The other tabs show the picture from when they were last seen, or the icon of the page. Private windows are left out on purpose.

## A fader changes the value by itself

A worn slider reports values that jump up and down. Raise **Fader threshold** in **Settings > Hardware**: a fader at rest then needs a larger change before it counts as moved.

## The cloud asks for signing in again

The service ends a sign-in that was taken back in the settings of the account or was not used for a long time. Sign in again on the page with profiles and backups. The profiles on this computer stay as they are.

## The calendar shows an old plan

Google may refresh the content behind the address of a calendar with a delay of several hours. The button **Check** in the settings of the key reads the address at once.

## The application has closed and opened again

After a failure MasterHUB X starts again by itself within a few seconds, and a message in the window offers to report the problem. When it fails three times within ten minutes and then once more, it stays closed. Start it by hand and [report the problem](#still-does-not-work).

Task Manager shows two processes of MasterHUB X. The small one brings the application back and ends together with it.

## Still does not work

Choose **Settings > Report a problem**. The form opens with the versions and the state of the modules already filled in. Do not attach a profile file with private addresses.
