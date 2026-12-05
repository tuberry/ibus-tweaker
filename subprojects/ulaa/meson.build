# SPDX-FileCopyrightText: tuberry
# SPDX-License-Identifier: GPL-3.0-or-later

project(
  'ulaa', 'cpp',
  version: '1.0',
  license: 'GPL-3.0-or-later',
  default_options: [
    'buildtype=release',
  ],
)

gen = executable(
  'unicode-latin-ascii-alpha',
  'unicode-latin-ascii-alpha.cpp',
  dependencies: [
    dependency('icu-uc'),
    dependency('icu-i18n'),
  ],
  override_options : [
    'cpp_std=c++23',
  ],
)
