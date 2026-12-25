//! Second-pass redaction for captured logs before persistence and export.
//!
//! The SDK already redacts before events leave the client. This pass is a
//! defense-in-depth guard in the local engine: sensitive structured keys are
//! masked, common key/value secret patterns in free-form text are masked and
//! the current pairing credential can be passed as an extra literal secret.

use serde_json::Value;

pub const REDACTED: &str = "[redacted]";

const SENSITIVE_KEYS: &[&str] = &[
    "authorization",
    "proxyauthorization",
    "cookie",
    "setcookie",
    "xapikey",
    "apikey",
    "password",
    "passwd",
    "pin",
    "pincode",
    "token",
    "accesstoken",
    "refreshtoken",
    "idtoken",
    "secret",
    "clientsecret",
    "sessionid",
    "creditcard",
    "ssn",
    "customerauth",
];

const TEXT_KEYS: &[&str] = &[
    "proxy-authorization",
    "authorization",
    "x-api-key",
    "api-key",
    "access_token",
    "accessToken",
    "refresh_token",
    "refreshToken",
    "id_token",
    "client_secret",
    "session_id",
    "api_key",
    "apikey",
    "password",
    "passwd",
    "token",
    "secret",
    "cookie",
    "pincode",
    "credit_card",
    "api-key",
    "pin",
    "ssn",
];

fn normalize_key(key: &str) -> String {
    key.chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .map(|ch| ch.to_ascii_lowercase())
        .collect()
}

pub fn is_sensitive_key(key: &str) -> bool {
    is_sensitive_key_with(key, &[])
}

pub fn is_sensitive_key_with(key: &str, extra_fields: &[String]) -> bool {
    let normalized = normalize_key(key);
    if normalized.is_empty() {
        return false;
    }
    extra_fields
        .iter()
        .map(|item| normalize_key(item))
        .any(|item| !item.is_empty() && item == normalized)
        || SENSITIVE_KEYS.iter().any(|item| *item == normalized)
        || normalized.ends_with("password")
        || normalized.ends_with("token")
        || normalized.ends_with("secret")
        || normalized.ends_with("apikey")
}

pub fn redact_json_value(value: &mut Value) {
    redact_json_value_with(value, &[], &[]);
}

pub fn redact_json_value_with(
    value: &mut Value,
    extra_fields: &[String],
    extra_query_keys: &[String],
) {
    match value {
        Value::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                if is_sensitive_key_with(&key, extra_fields) {
                    map.insert(key, Value::String(REDACTED.to_string()));
                } else if let Some(entry) = map.get_mut(&key) {
                    redact_json_value_with(entry, extra_fields, extra_query_keys);
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                redact_json_value_with(item, extra_fields, extra_query_keys);
            }
        }
        Value::String(text) => {
            let cleaned = redact_text_with_keys(text, &[], extra_query_keys);
            *text = cleaned;
        }
        _ => {}
    }
}

/// Replaces only literal secrets (for example the pairing credential) and
/// leaves built-in sensitive-key/pattern rules untouched.
pub fn redact_text_literals(text: &str, secrets: &[&str]) -> String {
    let mut result = text.to_string();
    for secret in secrets {
        result = replace_literal(&result, secret);
    }
    result
}

/// Recursively replaces literal secrets inside JSON string values.
pub fn redact_json_value_literals(value: &mut Value, secrets: &[&str]) {
    match value {
        Value::String(text) => {
            *text = redact_text_literals(text, secrets);
        }
        Value::Array(items) => {
            for item in items {
                redact_json_value_literals(item, secrets);
            }
        }
        Value::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let Some(mut entry) = map.remove(&key) else {
                    continue;
                };
                redact_json_value_literals(&mut entry, secrets);
                let safe_key = redact_text_literals(&key, secrets);
                map.insert(safe_key, entry);
            }
        }
        _ => {}
    }
}

/// Applies built-in redaction in redacted mode, or only literal secret masking
/// in reveal mode.
pub fn redact_text_for_mode(
    text: &str,
    secrets: &[&str],
    extra_keys: &[String],
    reveal_sensitive_values: bool,
) -> String {
    if reveal_sensitive_values {
        redact_text_literals(text, secrets)
    } else {
        redact_text_with_keys(text, secrets, extra_keys)
    }
}

pub fn redact_text_with_keys(text: &str, secrets: &[&str], extra_keys: &[String]) -> String {
    redact_text_internal(text, secrets, extra_keys)
}

fn replace_literal(text: &str, literal: &str) -> String {
    if literal.is_empty() {
        return text.to_string();
    }
    text.replace(literal, REDACTED)
}

fn is_delimiter(byte: u8) -> bool {
    byte.is_ascii_whitespace()
        || matches!(
            byte,
            b'&' | b';' | b',' | b'"' | b'\'' | b')' | b']' | b'}' | b'<' | b'>'
        )
}

/// Masks common `key=value` / `key: value` secret patterns and Bearer tokens.
pub fn redact_text(text: &str, secrets: &[&str]) -> String {
    redact_text_internal(text, secrets, &[])
}

fn redact_text_internal(text: &str, secrets: &[&str], extra_keys: &[String]) -> String {
    let mut result = text.to_string();
    for secret in secrets {
        result = replace_literal(&result, secret);
    }

    let mut bytes = result.into_bytes();
    // Mask `Bearer <credential>` token values while preserving the scheme word.
    let mut search_from = 0usize;
    while let Some(index) = find_ascii_case_insensitive(&bytes[search_from..], b"bearer") {
        let start = search_from + index;
        let preceding_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
        let mut value_start = start + 6;
        if preceding_ok {
            let whitespace_start = value_start;
            while value_start < bytes.len() && bytes[value_start].is_ascii_whitespace() {
                value_start += 1;
            }
            if value_start > whitespace_start && value_start < bytes.len() {
                let mut value_end = value_start;
                while value_end < bytes.len() && !is_delimiter(bytes[value_end]) {
                    value_end += 1;
                }
                if value_end > value_start {
                    bytes.splice(
                        value_start..value_end,
                        REDACTED.bytes().collect::<Vec<u8>>(),
                    );
                    search_from = value_start + REDACTED.len();
                    continue;
                }
            }
        }
        search_from = start + 6;
    }

    let mut text = String::from_utf8(bytes)
        .unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned());

    let mut keys: Vec<&str> = TEXT_KEYS.to_vec();
    let mut seen_lower: std::collections::HashSet<String> =
        keys.iter().map(|key| key.to_ascii_lowercase()).collect();
    for key in extra_keys.iter().map(String::as_str) {
        if key.is_empty() {
            continue;
        }
        let lowered = key.to_ascii_lowercase();
        if seen_lower.insert(lowered) {
            keys.push(key);
        }
    }
    keys.sort_by_key(|key| std::cmp::Reverse(key.len()));
    let lowered = text
        .as_bytes()
        .iter()
        .map(u8::to_ascii_lowercase)
        .collect::<Vec<u8>>();

    let mut replacements: Vec<(usize, usize)> = Vec::new();
    let mut cursor = 0usize;
    'outer: while cursor < lowered.len() {
        for key in &keys {
            let key_bytes = key.as_bytes();
            if cursor + key_bytes.len() > lowered.len() {
                continue;
            }
            let exact = lowered[cursor..cursor + key_bytes.len()]
                .iter()
                .zip(key_bytes.iter())
                .all(|(left, right)| left == &right.to_ascii_lowercase());
            if !exact {
                continue;
            }
            let preceding_ok = cursor == 0
                || (!lowered[cursor - 1].is_ascii_alphanumeric() && lowered[cursor - 1] != b'_');
            if !preceding_ok {
                continue;
            }
            let mut index = cursor + key_bytes.len();
            while index < lowered.len() && (lowered[index] == b' ' || lowered[index] == b'\t') {
                index += 1;
            }
            if index >= lowered.len() || (lowered[index] != b'=' && lowered[index] != b':') {
                continue;
            }
            index += 1;
            while index < lowered.len() && (lowered[index] == b' ' || lowered[index] == b'\t') {
                index += 1;
            }
            let value_start = index;
            while index < lowered.len() && !is_delimiter(lowered[index]) {
                index += 1;
            }
            if index > value_start {
                let value = &text[value_start..index];
                if value != REDACTED {
                    replacements.push((value_start, index));
                }
                cursor = index;
                continue 'outer;
            }
        }
        cursor += 1;
    }

    for (start, end) in replacements.into_iter().rev() {
        text.replace_range(start..end, REDACTED);
    }
    text
}

fn find_ascii_case_insensitive(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    for index in 0..=haystack.len() - needle.len() {
        if haystack[index..index + needle.len()]
            .iter()
            .zip(needle.iter())
            .all(|(left, right)| left.eq_ignore_ascii_case(right))
        {
            return Some(index);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn masks_sensitive_keys_and_text_patterns() {
        let mut value = json!({
            "authorization": "Bearer abc123",
            "nested": { "password": "hunter2", "safe": "visible", "customerEmail": "a@b.test" },
            "note": "sent Bearer abc123 and password=hunter2 token: abc"
        });
        redact_json_value(&mut value);
        let encoded = serde_json::to_string(&value).expect("serialize");
        assert!(!encoded.contains("abc123"));
        assert!(!encoded.contains("hunter2"));
        assert!(encoded.contains("visible"));
        assert!(encoded.contains(REDACTED));
    }

    #[test]
    fn masks_extra_literal_secret() {
        let cleaned = redact_text("pair with rc_secret_123456 now", &["rc_secret_123456"]);
        assert_eq!(cleaned, "pair with [redacted] now");
    }
}
