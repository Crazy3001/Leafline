//! Community drop lists: signing in through the browser. The sign-in page comes back to a
//! one-time address on this PC (127.0.0.1 on a free port), which hands its code to the page that
//! asked; the page trades the code for a token itself. Nothing read from the game passes here.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Url};
use tauri_plugin_opener::OpenerExt;

use crate::error::{Error, Result};

/// The community drop lists service.
const API: &str = "https://leafline-drops.leaflinemsc.workers.dev";
/// How long the browser has to come back.
const WAIT: Duration = Duration::from_secs(300);
/// Each sign-in started; an older one still waiting stops when a newer one begins.
static ATTEMPT: AtomicU64 = AtomicU64::new(0);

/// What the sign-in page sent back: a code and the state it was given, or why not.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInAnswer {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

/// Opens the provider's sign-in in the browser and waits for it to come back. `api` is the
/// service's address; in a debug build it may also be a local test copy on 127.0.0.1.
#[tauri::command]
pub async fn drops_sign_in(app: AppHandle, provider: String, state: String, challenge: String, api: Option<String>) -> Result<SignInAnswer> {
    if provider != "discord" && provider != "google" {
        return Err(Error::Invalid(format!("unknown sign-in: {provider}")));
    }
    let api = api.unwrap_or_else(|| API.to_owned());
    if api != API && !(cfg!(debug_assertions) && api.starts_with("http://127.0.0.1:")) {
        return Err(Error::Invalid(format!("Leafline does not sign in at {api}")));
    }
    let listener = TcpListener::bind("127.0.0.1:0")?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    let mut start = Url::parse(&format!("{api}/auth/{provider}/start")).map_err(|err| Error::Invalid(err.to_string()))?;
    start
        .query_pairs_mut()
        .append_pair("return_to", &format!("http://127.0.0.1:{port}/signed-in"))
        .append_pair("state", &state)
        .append_pair("challenge", &challenge);
    let attempt = ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
    app.opener().open_url(start.as_str(), None::<&str>).map_err(|err| Error::Invalid(err.to_string()))?;
    tauri::async_runtime::spawn_blocking(move || wait(&listener, attempt))
        .await
        .map_err(|err| Error::Invalid(err.to_string()))?
}

/// Answers requests until the one for `/signed-in` arrives, the wait runs out, or a newer
/// sign-in began.
fn wait(listener: &TcpListener, attempt: u64) -> Result<SignInAnswer> {
    let until = Instant::now() + WAIT;
    while Instant::now() < until {
        if ATTEMPT.load(Ordering::SeqCst) != attempt {
            return Ok(SignInAnswer { error: Some("replaced".into()), ..SignInAnswer::default() });
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(answer) = answer(stream) {
                    return Ok(answer);
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
            Err(err) => return Err(err.into()),
        }
    }
    Ok(SignInAnswer { error: Some("timeout".into()), ..SignInAnswer::default() })
}

/// Reads one request. The sign-in's answer gives a page saying the tab can be closed; anything
/// else (the browser asking for an icon) gets a 404 and the wait goes on.
fn answer(mut stream: TcpStream) -> Option<SignInAnswer> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).ok()?;
    let path = line.split_whitespace().nth(1).unwrap_or("/");
    let url = Url::parse(&format!("http://127.0.0.1{path}")).ok();
    let Some(url) = url.filter(|u| u.path() == "/signed-in") else {
        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return None;
    };
    let value = |key: &str| url.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned());
    let found = SignInAnswer { code: value("code"), state: value("state"), error: value("error") };
    let text = if found.code.is_some() {
        "Signed in to Leafline. You can close this tab."
    } else {
        "Sign-in was cancelled. You can close this tab."
    };
    let body = format!(
        "<!doctype html><meta charset=utf-8><title>Leafline</title><body style=\"font:16px system-ui;margin:3em;color:#1d2b22\"><p>{text}</p>"
    );
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    Some(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answer_is_read_from_the_return_address() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let attempt = ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
        let client = std::thread::spawn(move || {
            let mut icon = TcpStream::connect(("127.0.0.1", port)).unwrap();
            icon.write_all(b"GET /favicon.ico HTTP/1.1\r\n\r\n").unwrap();
            let mut back = TcpStream::connect(("127.0.0.1", port)).unwrap();
            back.write_all(b"GET /signed-in?state=abcdefgh&code=xyz HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
            let mut page = String::new();
            std::io::Read::read_to_string(&mut back, &mut page).unwrap();
            page
        });
        let found = wait(&listener, attempt).unwrap();
        assert_eq!(found.code.as_deref(), Some("xyz"));
        assert_eq!(found.state.as_deref(), Some("abcdefgh"));
        assert!(client.join().unwrap().contains("You can close this tab"));
    }
}
