//! HTTP Server Module
//!
//! Provides HTTP server functionality for file transfers on port 53317.
//! This module is platform-agnostic and integrates with the core's event system.

mod server;

pub use server::{HttpServer, HttpServerError};