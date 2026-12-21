//! The app's side of asking: a connection on this computer that the helper hands its
//! question to, and the answer it gets back (see `askpass`).

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::OnceLock;
use std::sync::atomic::Ordering;
use std::sync::mpsc::channel;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::{GitPrompt, MEMORY, NEXT_ID, PromptEvent, Question, Reply, SESSIONS, WAITING, tell};

/// Where the app listens for the helper, once it's started: None if it couldn't.
pub(super) fn port() -> Option<u16> {
    static PORT: OnceLock<Option<u16>> = OnceLock::new();
    *PORT.get_or_init(|| listen().ok())
}

/// Listen for the helper, on this computer only.
fn listen() -> std::io::Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || serve(stream));
        }
    });
    Ok(port)
}

/// The most a request can be: a question, its key and a word about how to ask it.
pub(super) const MOST: u64 = 64 * 1024;

#[derive(Serialize, Deserialize)]
pub(super) struct Request {
    pub(super) key: String,
    pub(super) prompt: String,
    /// The process id of the program asking (ssh, or git), when the helper knows it.
    #[serde(default)]
    pub(super) asker: Option<u32>,
    /// `SSH_ASKPASS_PROMPT`: "confirm" for a yes or no, "none" for a notice.
    #[serde(default)]
    pub(super) style: Option<String>,
}

/// The app's reply to the helper: `=` and the answer's first line (git and ssh read one), or
/// an empty line when there's none (cancelled, or not answered). Plain text, read back by
/// [`answer_in`].
pub(super) fn reply(answer: Option<&str>) -> String {
    match answer {
        Some(answer) => format!("={}\n", answer.lines().next().unwrap_or_default()),
        None => "\n".to_owned(),
    }
}

/// The answer in the app's [`reply`], if it has one.
pub(super) fn answer_in(reply: &str) -> Option<String> {
    reply
        .strip_prefix('=')
        .map(|answer| answer.trim_end_matches(['\n', '\r']).to_owned())
}

/// One question from the helper: read it, wait for the answer, and send it back.
fn serve(stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Ok(reading) = stream.try_clone() else {
        return;
    };
    let mut line = String::new();
    if BufReader::new(reading.take(MOST))
        .read_line(&mut line)
        .is_err()
    {
        return;
    }
    let Ok(request) = serde_json::from_str::<Request>(&line) else {
        return;
    };
    let _ = stream.set_read_timeout(None);
    let answer = ask(&request, &stream);
    let mut stream = stream;
    let _ = stream.write_all(reply(answer.as_deref()).as_bytes());
    let _ = stream.flush();
    let _ = stream.shutdown(std::net::Shutdown::Both);
}

/// The answer to `request`, from its command's session (None when there's none, or it was
/// cancelled). `stream` is the helper's connection: when it closes before an answer (ssh
/// stops a notice once a key is touched), the question is closed.
fn ask(request: &Request, stream: &TcpStream) -> Option<String> {
    let question = Question::read(&request.prompt, request.style.as_deref());
    let notice = matches!(question, Question::Touch { .. });
    let (id, prompt, receive) = {
        let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
        let session = sessions.get_mut(&request.key)?;
        if session.cancelled {
            return None;
        }
        // git asks for the password after the user name: it was typed with it.
        if let Question::Password { host, .. } = &question
            && let Some((site, password)) = session.password.take()
            && site == *host
        {
            return Some(password);
        }
        // Asked again by the program that asked before: what it was told didn't work.
        let again = session.asked.iter().any(|(prompt, asker)| {
            *prompt == request.prompt && (asker.is_none() || *asker == request.asker)
        });
        session.asked.push((request.prompt.clone(), request.asker));
        let mut memory = MEMORY.lock().unwrap_or_else(|e| e.into_inner());
        let remembered = memory.entry(session.memory).or_default();
        if again {
            remembered.remove(&request.prompt);
        } else if let Some(answer) = remembered.get(&request.prompt).cloned() {
            // Answered already in this action.
            if let (Question::SignIn { host }, Some(password)) = (&question, answer.password) {
                session.password = Some((host.clone(), password));
            }
            return Some(answer.text);
        }
        drop(memory);
        let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
        session.open.push(id);
        let (send, receive) = channel();
        // The helper stopping before an answer (ssh stops it; git's command was cancelled)
        // closes the question. It never sends anything more, so a read only ends when it does.
        if let Ok(mut watched) = stream.try_clone() {
            let gone = send.clone();
            std::thread::spawn(move || {
                let mut byte = [0u8; 1];
                let _ = watched.read(&mut byte);
                let _ = gone.send(Reply::Gone);
            });
        }
        WAITING
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id, send);
        let prompt = GitPrompt {
            id,
            question: question.clone(),
            folder: session.folder.clone(),
            command: session.command.clone(),
            again,
        };
        (id, prompt, receive)
    };
    tell(PromptEvent::Ask(prompt));
    let reply = receive.recv().unwrap_or(Reply::Gone);
    WAITING
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);
    let answer = {
        let mut sessions = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
        let mut session = sessions.get_mut(&request.key);
        if let Some(session) = session.as_mut() {
            session.open.retain(|open| *open != id);
        }
        match reply {
            Reply::Answer(Some(answer)) => {
                if let Some(session) = session {
                    // For the rest of the action (not a notice's, nor a yes or no's).
                    if !notice && !matches!(question, Question::Confirm { .. }) {
                        MEMORY
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .entry(session.memory)
                            .or_default()
                            .insert(request.prompt.clone(), answer.clone());
                    }
                    if let (Question::SignIn { host }, Some(password)) =
                        (&question, answer.password)
                    {
                        session.password = Some((host.clone(), password));
                    }
                }
                Ok(answer.text)
            }
            Reply::Answer(None) => {
                // Cancelled: the command asks nothing more (ssh would try its next key, or
                // a password). A notice is only hidden.
                if let (false, Some(session)) = (notice, session) {
                    session.cancelled = true;
                }
                Err(false)
            }
            Reply::Gone => Err(true),
        }
    };
    match answer {
        Ok(text) => Some(text),
        Err(gone) => {
            if gone {
                tell(PromptEvent::Closed(id));
            }
            None
        }
    }
}
