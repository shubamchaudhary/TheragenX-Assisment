package dev.caseintake;

import java.io.IOException;
import java.nio.file.*;
import java.security.*;
import java.util.*;

final class Sources {
    static String digest(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    static Map<String,Path> discover(Path root) throws IOException {
        var sources = new TreeMap<String,Path>();
        try (var paths = Files.walk(root)) {
            for (Path p : paths.filter(Files::isRegularFile).sorted().toList()) {
                var name = p.getFileName().toString();
                if (!name.endsWith(".txt") && !name.endsWith(".pdf")) continue;
                String id = name.substring(0,name.length()-4);
                if (id.isBlank()) throw new IOException("Document needs a filename before its extension.");
                var other = sources.get(id);
                if (other != null && !p.getParent().equals(other.getParent())) throw new IOException("Duplicate document id "+id);
                if (other == null || name.endsWith(".txt")) sources.put(id,p);
            }
        }
        if (sources.isEmpty()) throw new IOException("No reports found under "+root);
        return sources;
    }
}
