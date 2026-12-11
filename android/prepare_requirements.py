"""Stage the backend lockfile's wheels for Chaquopy's Android ABIs."""

import os
import subprocess
import sys
import tarfile
import tomllib
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from urllib.request import urlopen
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / ".trade-android-build"
WHEELS = BUILD / "wheels"
DOWNLOADS = BUILD / "downloads"
PYTHON = "3.13"
CHAQUOPY_TARGET = "3.13.16-0"
ARCHITECTURES = {"arm64-v8a": "aarch64-linux-android", "x86_64": "x86_64-linux-android"}
MIN_API = 24


def fetch(url, directory, expected_hash=None):
    destination = directory / url.rsplit("/", 1)[-1]
    directory.mkdir(parents=True, exist_ok=True)

    def valid(path):
        if not path.is_file():
            return False
        if expected_hash is None:
            return True
        algorithm, digest = expected_hash.split(":", 1)
        with path.open("rb") as stream:
            return file_digest(stream, algorithm).hexdigest() == digest

    if not valid(destination):
        temporary = destination.with_suffix(destination.suffix + ".part")
        with urlopen(url, timeout=60) as response, temporary.open("wb") as stream:
            copyfileobj(response, stream)
        if not valid(temporary):
            raise RuntimeError(f"Invalid checksum for {url}")
        temporary.replace(destination)
    return destination


def platform_tag(abi):
    return f"android_{MIN_API}_{abi.replace('-', '_')}"


def require_core_extension(wheel, ext_suffix):
    extension = f"pydantic_core/_pydantic_core{ext_suffix}"
    with ZipFile(wheel) as archive:
        if extension not in archive.namelist():
            raise RuntimeError(f"{wheel.name} does not contain {extension}")


def build_core(abi, source, version, ndk):
    target = ARCHITECTURES[abi]
    ext_suffix = f".cpython-{PYTHON.replace('.', '')}-{target}.so"
    expected = WHEELS / f"pydantic_core-{version}-cp313-cp313-{platform_tag(abi)}.whl"
    if expected.is_file():
        require_core_extension(expected, ext_suffix)
        return

    toolchain = ndk / "toolchains" / "llvm" / "prebuilt" / "windows-x86_64" / "bin"
    if not (toolchain / "clang.exe").is_file():
        raise RuntimeError(f"Android NDK compiler missing at {toolchain}")
    maven = "https://repo.maven.apache.org/maven2/com/chaquo/python/target"
    runtime_url = f"{maven}/{CHAQUOPY_TARGET}/target-{CHAQUOPY_TARGET}-{abi}.zip"
    runtime = fetch(runtime_url, DOWNLOADS)
    libraries = BUILD / "lib" / abi
    libraries.mkdir(parents=True, exist_ok=True)
    with ZipFile(runtime) as archive:
        with archive.open(f"jniLibs/{abi}/libpython{PYTHON}.so") as library:
            (libraries / f"libpython{PYTHON}.so").write_bytes(library.read())

    config = libraries / "pyo3.config"
    config.write_text(
        f"implementation=CPython\nversion={PYTHON}\nshared=true\nabi3=false\n"
        f"lib_name=python{PYTHON}\nlib_dir={libraries}\npointer_width=64\n"
        f"ext_suffix={ext_suffix}\n",
        encoding="utf-8",
    )
    target_key = target.upper().replace("-", "_")
    env = {
        **os.environ,
        "ANDROID_NDK_HOME": str(ndk),
        "ANDROID_API_LEVEL": str(MIN_API),
        "PYO3_CONFIG_FILE": str(config),
        f"CARGO_TARGET_{target_key}_LINKER": str(toolchain / "clang.exe"),
        f"CARGO_TARGET_{target_key}_RUSTFLAGS": (
            f"-C link-arg=--target={target}{MIN_API} -C link-arg=-Wl,-z,max-page-size=16384"
        ),
    }
    subprocess.run(
        [
            "uv", "tool", "run", "--python", sys.executable, "--from", "maturin==1.16.0",
            "maturin", "build", "--release", "--locked", "--target", target,
            "--interpreter", PYTHON, "--out", str(WHEELS),
        ],
        cwd=source, env=env, check=True,
    )
    if not expected.is_file():
        raise RuntimeError(f"Expected native wheel was not built: {expected.name}")
    require_core_extension(expected, ext_suffix)


def main(ndk):
    BUILD.mkdir(parents=True, exist_ok=True)
    requirements = BUILD / "requirements.txt"
    exported = subprocess.check_output(
        [
            "uv", "export", "--offline", "--no-cache", "--locked", "--no-dev", "--no-hashes",
            "--no-emit-project", "--no-annotate", "--no-header",
        ],
        cwd=ROOT / "backend", text=True,
    )
    requirements.write_text(exported, encoding="utf-8")
    locked = tomllib.loads((ROOT / "backend" / "uv.lock").read_text(encoding="utf-8"))
    packages = {(item["name"], item["version"]): item for item in locked["package"]}
    artifacts = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for spec in exported.splitlines():
            name, version = spec.split(";", 1)[0].strip().split("==", 1)
            package = packages[name, version]
            if name == "pydantic-core":
                core = package
                continue
            available = package.get("wheels", [])
            compatible = [item for item in available if item["url"].endswith("-none-any.whl")]
            if not compatible:
                for abi in ARCHITECTURES:
                    compatible.extend(item for item in available if item["url"].endswith(
                        f"-cp313-cp313-{platform_tag(abi)}.whl"
                    ))
                if len(compatible) != len(ARCHITECTURES):
                    raise RuntimeError(f"{name}=={version} has no wheel for every Android ABI")
            for wheel in compatible:
                artifacts.append(pool.submit(fetch, wheel["url"], WHEELS, wheel["hash"]))
        for artifact in artifacts:
            artifact.result()

    source = fetch(core["sdist"]["url"], DOWNLOADS, core["sdist"]["hash"])
    with tarfile.open(source) as archive:
        archive.extractall(BUILD, filter="data")
    for abi in ARCHITECTURES:
        build_core(abi, BUILD / source.name.removesuffix(".tar.gz"), core["version"], ndk.resolve())


if __name__ == "__main__":
    main(Path(sys.argv[1]))
