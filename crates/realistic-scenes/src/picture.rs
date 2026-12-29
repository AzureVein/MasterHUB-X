//! Reads the finished pictures with the codec of Windows.

use windows::Win32::Graphics::Imaging::{CLSID_WICImagingFactory, GUID_WICPixelFormat24bppRGB, IWICImagingFactory, WICBitmapDitherTypeNone, WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};

/// Closes what the thread has opened, also after an error.
struct Com(bool);
impl Drop for Com { fn drop(&mut self) { if self.0 { unsafe { CoUninitialize() } } } }

/// RGB from the lowest row to the highest, as OpenGL wants it.
pub fn read(file: &[u8], (width, height): (i32, i32)) -> Result<Vec<u8>, String> {
    let row = width as usize * 3;
    let read = || -> windows::core::Result<Option<Vec<u8>>> { unsafe {
        let _com = Com(CoInitializeEx(None, COINIT_MULTITHREADED).is_ok());
        let factory: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let stream = factory.CreateStream()?;
        stream.InitializeFromMemory(file)?;
        let frame = factory.CreateDecoderFromStream(&stream, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?.GetFrame(0)?;
        let picture = factory.CreateFormatConverter()?;
        picture.Initialize(&frame, &GUID_WICPixelFormat24bppRGB, WICBitmapDitherTypeNone, None, 0.0, WICBitmapPaletteTypeCustom)?;
        let (mut wide, mut high) = (0, 0);
        picture.GetSize(&mut wide, &mut high)?;
        if (wide, high) != (width as u32, height as u32) { return Ok(None); }
        let mut pixels = vec![0; row * height as usize];
        picture.CopyPixels(std::ptr::null(), row as u32, &mut pixels)?;
        Ok(Some(pixels))
    } };
    let pixels = read().map_err(|error| error.to_string())?.ok_or("a picture of another size")?;
    Ok(pixels.chunks_exact(row).rev().flatten().copied().collect())
}
