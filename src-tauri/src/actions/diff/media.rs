//! Pictures, sounds, videos, PDFs and textures in a diff, shown as they are rather than as
//! text (see `diff`).

use base64::Engine;
use serde::Serialize;
use ts_rs::TS;

/// What kind of file a picture, sound, video or 3D model is, to show it as one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    Image,
    Audio,
    Video,
    Model,
}

/// A picture, sound, video or 3D model before and after, as `data:` URLs: None where the
/// file doesn't exist, or (with its size known) is too big to show here.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub kind: MediaKind,
    /// Its extension, like "glb" (3D models are read by it).
    pub format: String,
    pub before: Option<String>,
    pub after: Option<String>,
    /// How big a picture is, width and height, when what's shown is a preview of it (a
    /// texture the window can't show by itself, made smaller when it's big).
    pub before_dimensions: Option<[u32; 2]>,
    pub after_dimensions: Option<[u32; 2]>,
    /// Why a side that's there can't be shown, like a kind of DDS that can't be read.
    pub before_note: Option<String>,
    pub after_note: Option<String>,
}

/// The kinds of files shown as what they are, with their types and how big they can be.
/// Textures the window can't show itself (Targa, DDS, OpenEXR, Photoshop…) are made into
/// PNG previews (textures.rs).
const MEDIA_TYPES: [(&str, MediaKind, &str); 27] = [
    ("png", MediaKind::Image, "image/png"),
    ("jpg", MediaKind::Image, "image/jpeg"),
    ("jpeg", MediaKind::Image, "image/jpeg"),
    ("gif", MediaKind::Image, "image/gif"),
    ("webp", MediaKind::Image, "image/webp"),
    ("bmp", MediaKind::Image, "image/bmp"),
    ("ico", MediaKind::Image, "image/x-icon"),
    ("avif", MediaKind::Image, "image/avif"),
    // Drawn as a picture (an <img>), where its scripts never run.
    ("svg", MediaKind::Image, "image/svg+xml"),
    ("wav", MediaKind::Audio, "audio/wav"),
    ("mp3", MediaKind::Audio, "audio/mpeg"),
    ("ogg", MediaKind::Audio, "audio/ogg"),
    ("oga", MediaKind::Audio, "audio/ogg"),
    ("opus", MediaKind::Audio, "audio/ogg"),
    ("flac", MediaKind::Audio, "audio/flac"),
    ("m4a", MediaKind::Audio, "audio/mp4"),
    ("aac", MediaKind::Audio, "audio/aac"),
    ("mp4", MediaKind::Video, "video/mp4"),
    ("m4v", MediaKind::Video, "video/mp4"),
    ("webm", MediaKind::Video, "video/webm"),
    ("mov", MediaKind::Video, "video/quicktime"),
    ("glb", MediaKind::Model, "model/gltf-binary"),
    ("gltf", MediaKind::Model, "model/gltf+json"),
    ("obj", MediaKind::Model, "model/obj"),
    ("fbx", MediaKind::Model, "application/octet-stream"),
    ("stl", MediaKind::Model, "model/stl"),
    ("ply", MediaKind::Model, "application/octet-stream"),
];

/// Files bigger than this aren't shown here (they'd have to go to the window whole).
pub(super) fn media_limit(kind: MediaKind) -> u64 {
    const MB: u64 = 1024 * 1024;
    match kind {
        MediaKind::Image => 20 * MB,
        MediaKind::Audio => 50 * MB,
        MediaKind::Video => 80 * MB,
        MediaKind::Model => 40 * MB,
    }
}

/// Textures are read here, not in the window, so they can be bigger (Photoshop files of
/// a few hundred megabytes are common).
pub(super) const TEXTURE_LIMIT: u64 = 400 * 1024 * 1024;

/// Kinds of files that are text as well, to show line by line too: SVGs, and 3D models
/// like OBJ and glTF.
pub(super) fn also_text(kind: MediaKind, mime: &str) -> bool {
    kind == MediaKind::Model || mime == "image/svg+xml"
}

/// The file's kind and type, if it's one shown as what it is.
pub(super) fn media_type(file: &str) -> Option<(MediaKind, &'static str)> {
    let extension = file.rsplit_once('.')?.1.to_ascii_lowercase();
    if crate::textures::reads(&extension) {
        return Some((MediaKind::Image, "image/png"));
    }
    MEDIA_TYPES
        .iter()
        .find(|(known, _, _)| *known == extension)
        .map(|(_, kind, mime)| (*kind, *mime))
}

/// A texture's preview as a `data:` URL, with its size, or why it can't be shown.
pub(super) fn texture_side(
    format: &str,
    data: Option<Vec<u8>>,
) -> (Option<String>, Option<[u32; 2]>, Option<String>) {
    let Some(bytes) = data else {
        return (None, None, None);
    };
    match crate::textures::preview(format, &bytes) {
        Ok(preview) => (
            Some(data_url("image/png", &preview.png)),
            Some([preview.width, preview.height]),
            None,
        ),
        Err(note) => (None, None, Some(note)),
    }
}

pub(super) fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}
