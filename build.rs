/// Gives the Windows program its icon. logo/make.py makes that file.
fn main() {
    println!("cargo:rerun-if-changed=logo/openfoh.res");
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        println!("cargo:rustc-link-arg-bins={}/logo/openfoh.res", env!("CARGO_MANIFEST_DIR"));
    }
}
