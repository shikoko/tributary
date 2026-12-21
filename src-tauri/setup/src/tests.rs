use crate::launch::{Installed, Launch, installer_args, parse, target, update_args};
use crate::placement::{Display, middle_of_display};

fn args(line: &str) -> Vec<String> {
    line.split(' ').map(String::from).collect()
}

#[test]
fn reads_what_the_updater_starts_it_with() {
    // Tauri's updater: passive, update, restart, the app's own arguments, then ours.
    let launch = parse(args("/P /UPDATE /R /ARGS /INSTALLED=C:\\Apps\\Tributary"));
    assert!(launch.update && launch.restart && !launch.silent && !launch.everyone);
    assert_eq!(launch.installed.as_deref(), Some("C:\\Apps\\Tributary"));
    assert_eq!(launch.pass_on, args("/UPDATE /R /ARGS"));
    assert_eq!(installer_args(&launch.pass_on), args("/S /UPDATE /R /ARGS"));
}

#[test]
fn updates_tributary_in_its_own_folder() {
    let install = Installed {
        folder: "D:\\My Tools\\Tributary".into(),
        version: None,
        everyone: false,
    };
    let launch = parse(args("/P /UPDATE /R /INSTALLED=D:\\My"));
    // The folder it's in goes to the installer, last, whatever the registry says.
    assert_eq!(
        update_args(&launch.pass_on, Some(&install)),
        ["/S", "/UPDATE", "/R", "/D=D:\\My Tools\\Tributary"].map(String::from)
    );
    // A folder that came for it wins, and with nothing installed, nothing's added.
    assert_eq!(
        update_args(&args("/UPDATE /D=E:\\Tributary"), Some(&install)),
        args("/S /UPDATE /D=E:\\Tributary")
    );
    assert_eq!(update_args(&args("/UPDATE"), None), args("/S /UPDATE"));
}

#[test]
fn reads_an_update_at_quitting() {
    let launch = parse(args("/P /UPDATE"));
    assert!(launch.update && !launch.restart);
    assert_eq!(installer_args(&launch.pass_on), args("/S /UPDATE"));
}

#[test]
fn reads_a_silent_install_for_everyone() {
    let launch = parse(args("/S /D=D:\\Tools\\Tributary /ALLUSERS /NS"));
    assert!(launch.silent && launch.everyone && !launch.update);
    // The folder goes last, as NSIS wants it.
    assert_eq!(
        installer_args(&launch.pass_on),
        args("/S /NS /D=D:\\Tools\\Tributary")
    );
}

#[test]
fn reads_the_uninstall_window_s_folder() {
    let launch = parse(args(
        "/UNINSTALL=C:\\Users\\maya\\AppData\\Local\\Tributary",
    ));
    assert_eq!(
        launch.uninstall.as_deref(),
        Some("C:\\Users\\maya\\AppData\\Local\\Tributary")
    );
    assert!(launch.pass_on.is_empty() && !launch.update && !launch.silent);
}

#[test]
fn updates_the_tributary_that_asked() {
    let installs = [
        Installed {
            folder: "C:\\Users\\maya\\AppData\\Local\\Tributary".into(),
            version: None,
            everyone: false,
        },
        Installed {
            folder: "C:\\Program Files\\Tributary".into(),
            version: None,
            everyone: true,
        },
    ];
    let everyone =
        |folder: Option<&str>| target(&installs, folder).is_some_and(|install| install.everyone);
    assert!(everyone(Some("c:\\program files\\tributary\\")));
    assert!(!everyone(Some(
        "C:\\Users\\maya\\AppData\\Local\\Tributary"
    )));
    // Unknown, or not said (an older Tributary): the one just for you first.
    assert!(!everyone(Some("D:\\Elsewhere")));
    assert!(!everyone(None));
    assert!(target(&installs[1..], None).is_some_and(|install| install.everyone));
    assert_eq!(Launch::default().installed, None);
}

#[test]
fn an_update_opens_on_the_display_tributary_was_on() {
    let display = |x, y, width, height, scale| Display {
        x,
        y,
        width,
        height,
        scale,
    };
    // The main display, a second one to its right, and a third to the left of the main
    // one (negative places), at 150%.
    let displays = [
        display(0, 0, 1920, 1080, 1.0),
        display(1920, 0, 2560, 1440, 1.0),
        display(-2880, 0, 2880, 1620, 1.5),
    ];
    // Window size 720×480: in the middle of each display.
    assert_eq!(
        middle_of_display(&displays, (2500, 700)),
        Some((1920 + 920, 480))
    );
    assert_eq!(middle_of_display(&displays, (100, 100)), Some((600, 300)));
    // At 150% it's 1080×720.
    assert_eq!(
        middle_of_display(&displays, (-100, 50)),
        Some((-2880 + 900, 450))
    );
    // On a display that isn't connected now: left where the system puts it.
    assert_eq!(middle_of_display(&displays, (9000, 100)), None);
    assert_eq!(middle_of_display(&[], (100, 100)), None);
    // A display smaller than the window: from its corner.
    assert_eq!(
        middle_of_display(&[display(0, 0, 640, 400, 1.0)], (10, 10)),
        Some((0, 0))
    );
}
