import { BINARY_MARKER, LAUNCHER_MARKER } from "./bin-dir";

/**
 * The `install.sh` that end users pipe into `sh` to install the CLI `name` from `baseUrl`, the address of
 * a release made by `crew release`. The script picks the archive for their system, checks it against
 * `SHA256SUMS`, signs the binary on macOS and puts it into `~/.local/bin`, like `crew install` does.
 * Like `crew install`, it only replaces a file there that crew created.
 */
export function generateInstallScript(name: string, baseUrl: string): string {
    return `#!/bin/sh
# Installs ${name} into ~/.local/bin. Run it with:
#   curl -fsSL ${baseUrl}/install.sh | sh
set -eu

name=${quote(name)}
base_url=${quote(baseUrl)}
install_dir="$HOME/.local/bin"
target="$install_dir/$name"

fail() {
    echo "error: $*" >&2
    exit 1
}

case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "There is no build of $name for $(uname -s)." ;;
esac

case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "There is no build of $name for $(uname -m)." ;;
esac

# A shell under Rosetta reports x86_64 on Apple silicon, where the arm64 build runs natively.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
    arch=arm64
fi

if [ -e "$target" ] && ! grep -q -e ${quote(BINARY_MARKER)} -e ${quote(LAUNCHER_MARKER)} "$target"; then
    fail "$target already exists and was not created by crew.
Remove it yourself if you want to replace it."
fi

download() {
    if command -v curl >/dev/null 2>&1; then
        curl -fsSL "$1" -o "$2"
    elif command -v wget >/dev/null 2>&1; then
        wget -q "$1" -O "$2"
    else
        fail "Install curl or wget to download $name."
    fi
}

sha256() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | awk '{ print $1 }'
    else
        shasum -a 256 "$1" | awk '{ print $1 }'
    fi
}

archive="$name-$os-$arch.tar.gz"
checksums=SHA256SUMS
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir" "$target.$$"' EXIT

echo "Downloading $archive"
download "$base_url/$archive" "$tmp_dir/$archive" || fail "Could not download $base_url/$archive."
download "$base_url/$checksums" "$tmp_dir/$checksums" || fail "Could not download $base_url/$checksums."

expected="$(awk -v file="$archive" '$2 == file { print $1 }' "$tmp_dir/$checksums")"
[ -n "$expected" ] || fail "$checksums lists no $archive."
[ "$(sha256 "$tmp_dir/$archive")" = "$expected" ] || fail "The checksum of $archive does not match $checksums."

tar -xzf "$tmp_dir/$archive" -C "$tmp_dir"

# Recent macOS versions kill binaries that are not signed on the machine they run on; ad hoc is enough.
if [ "$os" = darwin ]; then
    codesign --force --sign - "$tmp_dir/$name" 2>/dev/null || fail "Could not sign $name."
fi

# Copied next to the target first, so the rename replaces it in one step, even while it runs.
mkdir -p "$install_dir"
cp "$tmp_dir/$name" "$target.$$"
chmod 755 "$target.$$"
mv -f "$target.$$" "$target"
echo "Installed $name to $target"

case ":$PATH:" in
    *":$install_dir:"*) ;;
    *)
        echo
        echo "$install_dir is not on your PATH, so your shell won't find $name yet. Add this to your shell profile:"
        echo '  export PATH="$HOME/.local/bin:$PATH"'
        ;;
esac
`;
}

/** Quotes `value` for the shell. */
function quote(value: string) {
    return `'${value.replaceAll("'", `'\\''`)}'`;
}
