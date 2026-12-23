//! Passwords in the Windows Credential Manager. Windows encrypts them for the account of the user, and they never get into a profile.

use windows::core::{HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::ERROR_NOT_FOUND;
use windows::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
use windows::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

const MISSING: HRESULT = HRESULT::from_win32(ERROR_NOT_FOUND.0);

fn wide(text: &str) -> Vec<u16> { text.encode_utf16().chain([0]).collect() }

/// 256 random bits that nobody can guess, as 64 characters.
pub fn random_token() -> Result<String, String> {
    let mut bytes = [0; 32];
    // SAFETY: Windows only fills the buffer.
    unsafe { BCryptGenRandom(None, &mut bytes, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }.ok().map_err(|error| format!("Nie udało się utworzyć tokenu: {error}"))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// `None` when nothing is stored under this name.
pub fn read_secret(name: &str) -> Result<Option<String>, String> {
    let name = wide(name);
    let mut found = std::ptr::null_mut::<CREDENTIALW>();
    // SAFETY: the name ends with zero. On success Windows gives a credential that is valid until `CredFree`.
    unsafe {
        match CredReadW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None, &mut found) {
            Err(error) if error.code() == MISSING => return Ok(None),
            result => result.map_err(|error| format!("Nie udało się odczytać hasła z Windows: {error}"))?,
        }
        let credential = &*found;
        let bytes = if credential.CredentialBlobSize == 0 { &[][..] } else { std::slice::from_raw_parts(credential.CredentialBlob, credential.CredentialBlobSize as usize) };
        let text = String::from_utf8(bytes.to_vec());
        CredFree(found.cast());
        text.map(Some).map_err(|_| "Hasło zapisane w Windows jest uszkodzone. Wpisz je jeszcze raz.".into())
    }
}

/// `None` removes the password.
pub fn store_secret(name: &str, secret: Option<&str>) -> Result<(), String> {
    let mut name = wide(name);
    let Some(secret) = secret else {
        // SAFETY: the name ends with zero.
        return match unsafe { CredDeleteW(PCWSTR(name.as_ptr()), CRED_TYPE_GENERIC, None) } {
            Err(error) if error.code() != MISSING => Err(format!("Nie udało się usunąć hasła z Windows: {error}")),
            _ => Ok(()),
        };
    };
    let mut bytes = secret.as_bytes().to_vec();
    let credential = CREDENTIALW {
        Type: CRED_TYPE_GENERIC, TargetName: PWSTR(name.as_mut_ptr()), CredentialBlobSize: bytes.len() as u32, CredentialBlob: bytes.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE, ..Default::default()
    };
    // SAFETY: Windows copies the credential, and both buffers live until the call ends.
    unsafe { CredWriteW(&credential, 0) }.map_err(|error| format!("Nie udało się zapisać hasła w Windows: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_token_is_different() {
        let (first, second) = (random_token().unwrap(), random_token().unwrap());
        assert!(first.len() == 64 && first.bytes().all(|byte| byte.is_ascii_hexdigit()) && first != second);
    }

    #[test]
    fn a_password_is_stored_replaced_and_removed() {
        let name = format!("masterhub-x-test/{}", std::process::id());
        assert_eq!(read_secret(&name), Ok(None));
        for secret in ["zażółć", "other"] {
            store_secret(&name, Some(secret)).unwrap();
            assert_eq!(read_secret(&name), Ok(Some(secret.into())));
        }
        store_secret(&name, None).unwrap();
        assert_eq!(read_secret(&name), Ok(None));
        assert_eq!(store_secret(&name, None), Ok(()));
    }
}
