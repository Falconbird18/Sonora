use std::{path::Path, process::Stdio, time::Duration};
use tokio::{process::Command, sync::Semaphore, time::timeout};

const MAX_PIXELS: u64 = 12_000_000;
static RASTERS: Semaphore = Semaphore::const_new(3);

fn dimensions_valid(page: u32, width: u32, height: u32) -> bool {
    page > 0 && width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS
}

#[cfg(not(windows))]
fn ghostscript_executable() -> std::path::PathBuf {
    "gs".into()
}

#[cfg(windows)]
fn ghostscript_executable() -> std::path::PathBuf {
    let installations =
        std::env::var_os("ProgramFiles").map(|dir| std::path::PathBuf::from(dir).join("gs"));
    installations
        .and_then(|dir| std::fs::read_dir(dir).ok())
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter_map(|dir| {
            let name = dir.file_name();
            let version = name
                .to_str()?
                .strip_prefix("gs")?
                .split('.')
                .map(str::parse::<u32>)
                .collect::<Result<Vec<_>, _>>()
                .ok()?;
            let executable = dir.path().join("bin").join("gswin64c.exe");
            executable.is_file().then_some((version, executable))
        })
        .max_by(|(a, _), (b, _)| a.cmp(b))
        .map(|(_, executable)| executable)
        .unwrap_or_else(|| "gswin64c".into())
}

async fn raster(path: &Path, page: u32, width: u32, height: u32) -> Result<Vec<u8>, String> {
    if !dimensions_valid(page, width, height) {
        return Err("Invalid scan raster dimensions".into());
    }
    let path = path.canonicalize().map_err(|error| error.to_string())?;
    if !path.is_file()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
    {
        return Err("Scan rasterization requires a local PDF".into());
    }

    // Use extra samples to retain thin staff lines, with a bounded intermediate raster.
    let pixels = u64::from(width) * u64::from(height);
    let sampling = (1u32..=4)
        .rev()
        .find(|&factor| pixels * u64::from(factor * factor) <= 24_000_000)
        .unwrap_or(1);
    let _permit = RASTERS.acquire().await.map_err(|error| error.to_string())?;
    let mut command = Command::new(ghostscript_executable());
    command
        .args([
            "-q",
            "-dSAFER",
            "-dBATCH",
            "-dNOPAUSE",
            "-dFIXEDMEDIA",
            "-dPDFFitPage",
            "-dUseCropBox",
            "-sDEVICE=png16m",
            "-sOutputFile=%stdout%",
        ])
        .arg(format!("-r{}", 72 * sampling))
        .arg(format!("-g{}x{}", width * sampling, height * sampling))
        .arg(format!("-dDownScaleFactor={sampling}"))
        .arg(format!("-dFirstPage={page}"))
        .arg(format!("-dLastPage={page}"))
        .arg("-f")
        .arg(path)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    // User-level Ghostscript environment options should not alter application renders.
    command.env_remove("GS_OPTIONS");
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let output = timeout(Duration::from_secs(5), command.output())
        .await
        .map_err(|_| "Scan renderer timed out".to_string())?
        .map_err(|error| error.to_string())?;
    if output.status.success() && output.stdout.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok(output.stdout)
    } else {
        Err("Scan renderer could not produce a page".into())
    }
}

#[tauri::command]
pub async fn raster_local_scan(
    path: String,
    page: u32,
    width: u32,
    height: u32,
) -> Result<tauri::ipc::Response, String> {
    raster(Path::new(&path), page, width, height)
        .await
        .map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_size_budget_is_enforced() {
        assert!(dimensions_valid(1, 800, 1200));
        assert!(!dimensions_valid(0, 800, 1200));
        assert!(!dimensions_valid(1, u32::MAX, 1200));
    }

    #[tokio::test]
    #[ignore = "requires Ghostscript and a user-supplied local benchmark PDF"]
    async fn local_scan_benchmark() {
        let path = std::env::var_os("SONORA_SCAN_BENCHMARK").expect("local PDF path");
        let mut samples = Vec::new();
        for page in [1, 2, 9, 30, 57, 60, 90, 121] {
            let start = std::time::Instant::now();
            let png = raster(Path::new(&path), page, 578, 760).await.unwrap();
            assert!(png.len() > 1000);
            assert_eq!(&png[16..24], &[0, 0, 2, 66, 0, 0, 2, 248]);
            samples.push(start.elapsed().as_secs_f64() * 1000.0);
        }
        samples.sort_by(f64::total_cmp);
        println!("Native scan raster milliseconds: {samples:?}");
    }
}
