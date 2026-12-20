# Tributary for Fedora, as COPR builds it (shikoko/tributary): the files of the .rpm the
# Build workflow made for the release, unchanged, in a package COPR can build and sign.
# fedora/srpm.sh makes the source package from the release's two .rpm files and writes the
# version in (COPR rebuilds it with no other input).
Name:           tributary
Version:        @VERSION@
Release:        1%{?dist}
Summary:        A fast, friendly git client
License:        MIT
URL:            https://github.com/shikoko/tributary
Source0:        tributary-x86_64.rpm
Source1:        tributary-aarch64.rpm
ExclusiveArch:  x86_64 aarch64
BuildRequires:  cpio
Requires:       git
Recommends:     git-lfs

# Built already: kept as it is, with no debug package, stripping or build-id links. The
# libraries it needs are found in it as usual; the GStreamer plugin in its own folder isn't
# offered to other packages.
%global debug_package %{nil}
%global __strip /bin/true
%global _build_id_links none
%global __provides_exclude_from ^%{_prefix}/lib/Tributary/.*$

%description
A fast, friendly git client: a commit graph that's easy to read, Undo for almost
everything, pull requests in the app, and first-class Git LFS, locks and art diffs.

%prep
%setup -q -c -T
%ifarch x86_64
rpm2cpio %{SOURCE0} | cpio -idm --quiet
%endif
%ifarch aarch64
rpm2cpio %{SOURCE1} | cpio -idm --quiet
%endif

%install
cp -a usr %{buildroot}/
# Its files, and the folders of its own.
(cd %{buildroot} && find . -type f -o -type l) | sed -e 's|^\.||' -e 's|.*|"&"|' > files.list
(cd %{buildroot} && find ./usr/lib/Tributary -type d) | sed -e 's|^\.||' -e 's|.*|%%dir "&"|' >> files.list

%files -f files.list
