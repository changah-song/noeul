cmake_minimum_required(VERSION 3.18)
project(naturalvoices CXX)
set(CMAKE_CXX_STANDARD 17)

# One bridge per engine, so a phone whose processor can't run one never loads it.
function(add_bridge name engine)
  add_library(${engine} SHARED IMPORTED)
  set_target_properties(${engine} PROPERTIES
    IMPORTED_LOCATION ${CMAKE_SOURCE_DIR}/../../../prebuilt/${ANDROID_ABI}/lib${engine}.so
    IMPORTED_NO_SONAME TRUE)
  add_library(${name} SHARED ${name}.cpp)
  # Fail the build, not the app, on a function the engine doesn't have.
  target_link_options(${name} PRIVATE -Wl,-z,defs)
  target_link_libraries(${name} ${engine})
endfunction()

add_bridge(neutts_bridge neutts)
add_bridge(phonon_bridge ptts_ffi)
