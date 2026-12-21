//! The stand-in for Bitbucket's API: the requests it was sent, its switches, and the server.

use super::*;

/// One request the stand-in was sent.
#[derive(Debug, Clone)]
pub(super) struct Asked {
    pub(super) method: String,
    /// Its path after `/2.0`, without the query.
    pub(super) path: String,
    pub(super) query: String,
    /// Who it was signed in as: "email:token", from its Basic authorization.
    pub(super) who: Option<String>,
    pub(super) if_none_match: Option<String>,
    /// What it takes back, from its Accept header.
    pub(super) accept: Option<String>,
    pub(super) body: Value,
}

impl Asked {
    pub(super) fn token(&self) -> Option<&str> {
        self.who.as_deref()?.split_once(':').map(|(_, token)| token)
    }
}

/// An answer: its status, headers and body.
pub(super) struct Reply {
    pub(super) status: u16,
    pub(super) headers: Vec<(&'static str, String)>,
    pub(super) body: String,
}

pub(super) fn reply(status: u16, body: Value) -> Reply {
    Reply {
        status,
        headers: Vec::new(),
        body: body.to_string(),
    }
}

pub(super) fn recorded(status: u16, text: &str) -> Reply {
    Reply {
        status,
        headers: Vec::new(),
        body: text.to_owned(),
    }
}

/// Bitbucket's error answer.
pub(super) fn error(status: u16, message: &str, required: &[&str]) -> Reply {
    let mut body = json!({ "type": "error", "error": { "message": message } });
    if !required.is_empty() {
        body["error"]["detail"] = json!({ "required": required, "granted": ["account"] });
    }
    reply(status, body)
}

/// What the stand-in is told to do differently.
#[derive(Default)]
pub(super) struct Switches {
    /// Turn every sign-in down, as for a token that has expired.
    pub(super) refuse_all: bool,
    /// Answer the next request with "429 Too Many Requests".
    pub(super) too_many: bool,
    /// How pipeline #189 ended.
    pub(super) ended: Ended,
}

/// How pipeline #189 ended, as the stand-in tells it.
#[derive(Default, Clone, Copy, PartialEq)]
pub(super) enum Ended {
    /// Its tests failed.
    #[default]
    Failed,
    /// It was stopped while its tests ran.
    Stopped,
    /// Its tests failed, and it's read a moment after: completed, without a result yet.
    NoResultYet,
    /// Read the moment its tests failed: neither it nor their step has a result yet.
    StepNoResultYet,
}

/// The stand-in: its address, what it was asked, and its switches.
pub(super) struct StandIn {
    pub(super) root: String,
    pub(super) asked: Arc<Mutex<Vec<Asked>>>,
    pub(super) switches: Arc<Mutex<Switches>>,
}

impl StandIn {
    pub(super) fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let root = format!("http://{}", listener.local_addr().unwrap());
        let asked = Arc::new(Mutex::new(Vec::new()));
        let switches = Arc::new(Mutex::new(Switches::default()));
        let (kept, told, at) = (asked.clone(), switches.clone(), root.clone());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let Some(request) = read_request(&stream) else {
                    continue;
                };
                let answer = answer(&request, &mut told.lock().unwrap(), &format!("{at}/2.0"));
                kept.lock().unwrap().push(request);
                let mut head = format!(
                    "HTTP/1.1 {} Stand-in\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
                    answer.status,
                    answer.body.len()
                );
                for (name, value) in &answer.headers {
                    head.push_str(&format!("{name}: {value}\r\n"));
                }
                head.push_str("\r\n");
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(answer.body.as_bytes());
            }
        });
        StandIn {
            root,
            asked,
            switches,
        }
    }

    /// What it was asked since the last time this was called.
    pub(super) fn asked(&self) -> Vec<Asked> {
        std::mem::take(&mut *self.asked.lock().unwrap())
    }

    pub(super) fn switch(&self, change: impl FnOnce(&mut Switches)) {
        change(&mut self.switches.lock().unwrap());
    }
}

fn read_request(stream: &std::net::TcpStream) -> Option<Asked> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_owned();
    let target = parts.next()?.to_owned();
    let (mut length, mut who, mut if_none_match, mut accept) = (0, None, None, None);
    loop {
        let mut header = String::new();
        reader.read_line(&mut header).ok()?;
        let header = header.trim();
        if header.is_empty() {
            break;
        }
        let (name, value) = header.split_once(':')?;
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "content-length" => length = value.parse().ok()?,
            "if-none-match" => if_none_match = Some(value.to_owned()),
            "accept" => accept = Some(value.to_owned()),
            "authorization" => {
                let encoded = value.strip_prefix("Basic ")?;
                let decoded = base64::engine::general_purpose::STANDARD
                    .decode(encoded)
                    .ok()?;
                who = Some(String::from_utf8(decoded).ok()?);
            }
            _ => {}
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).ok()?;
    let target = target.strip_prefix("/2.0")?;
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    Some(Asked {
        method,
        path: path.to_owned(),
        query: query.to_owned(),
        who,
        if_none_match,
        accept,
        body: serde_json::from_slice(&body).unwrap_or(Value::Null),
    })
}

pub(super) fn paths(asked: &[Asked]) -> Vec<String> {
    asked
        .iter()
        .map(|asked| format!("{} {}", asked.method, asked.path))
        .collect()
}
