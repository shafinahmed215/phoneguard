import fs from 'fs/promises';
import path from 'path';
import { config } from '../config.js';
import { logger } from './logger.js';

/**
 * Storage Service for handling encrypted media file storage
 * 
 * This service manages the storage and retrieval of encrypted media files
 * (photos, audio) that are stored on the server filesystem. Files are stored
 * outside the public web directory for security.
 */

export class StorageService {
  private vaultPath: string;

  constructor() {
    // Use configured vault path or default to server/data/media-vault
    this.vaultPath = config.resolvedVaultPath || path.resolve(process.cwd(), 'data', 'media-vault');
    this.ensureVaultExists();
  }

  /**
   * Ensure the media vault directory exists
   */
  private async ensureVaultExists(): Promise<void> {
    try {
      await fs.mkdir(this.vaultPath, { recursive: true });
      logger.info({ vaultPath: this.vaultPath }, 'Media vault directory initialized');
    } catch (err: any) {
      logger.error({ err: err.message, vaultPath: this.vaultPath }, 'Failed to create media vault directory');
      throw new Error(`Storage vault unavailable: ${err.message}`);
    }
  }

  /**
   * Save an encrypted media blob to storage
   * 
   * @param mediaId - Unique identifier for the media file
   * @param buffer - Encrypted file buffer
   * @returns Storage key (filename) for retrieval
   */
  async save(mediaId: string, buffer: Buffer): Promise<string> {
    try {
      // Generate secure filename using UUID to prevent directory traversal
      const filename = `${mediaId}.enc`;
      const filePath = path.join(this.vaultPath, filename);

      // Ensure file is saved outside public directories
      const normalizedPath = path.normalize(filePath);
      if (!normalizedPath.startsWith(path.normalize(this.vaultPath))) {
        throw new Error('Invalid storage path detected');
      }

      await fs.writeFile(filePath, buffer);
      logger.info({ mediaId, filename, size: buffer.length }, 'Media blob stored successfully');

      return filename;
    } catch (err: any) {
      logger.error({ err: err.message, mediaId }, 'Failed to store media blob');
      throw new Error(`Storage write failed: ${err.message}`);
    }
  }

  /**
   * Retrieve an encrypted media blob from storage
   * 
   * @param storageKey - The storage key (filename) returned by save()
   * @returns Buffer containing the encrypted file, or null if not found
   */
  async get(storageKey: string): Promise<Buffer | null> {
    try {
      // Sanitize the storage key to prevent directory traversal
      const sanitizedKey = path.basename(storageKey);
      const filePath = path.join(this.vaultPath, sanitizedKey);

      // Verify the resolved path is within the vault
      const normalizedPath = path.normalize(filePath);
      if (!normalizedPath.startsWith(path.normalize(this.vaultPath))) {
        throw new Error('Invalid storage key - potential path traversal attempt');
      }

      // Check if file exists
      try {
        await fs.access(filePath);
      } catch {
        logger.warn({ storageKey }, 'Media blob not found in storage');
        return null;
      }

      const buffer = await fs.readFile(filePath);
      logger.debug({ storageKey, size: buffer.length }, 'Media blob retrieved from storage');
      return buffer;

    } catch (err: any) {
      logger.error({ err: err.message, storageKey }, 'Failed to retrieve media blob');
      return null;
    }
  }

  /**
   * Delete an encrypted media blob from storage
   * 
   * @param storageKey - The storage key (filename) to delete
   * @returns true if deleted successfully, false otherwise
   */
  async delete(storageKey: string): Promise<boolean> {
    try {
      const sanitizedKey = path.basename(storageKey);
      const filePath = path.join(this.vaultPath, sanitizedKey);

      // Verify the resolved path is within the vault
      const normalizedPath = path.normalize(filePath);
      if (!normalizedPath.startsWith(path.normalize(this.vaultPath))) {
        throw new Error('Invalid storage key - potential path traversal attempt');
      }

      await fs.unlink(filePath);
      logger.info({ storageKey }, 'Media blob deleted from storage');
      return true;

    } catch (err: any) {
      if (err.code === 'ENOENT') {
        logger.debug({ storageKey }, 'Media blob already deleted or not found');
        return true; // Consider already deleted as success
      }
      logger.error({ err: err.message, storageKey }, 'Failed to delete media blob');
      return false;
    }
  }

  /**
   * Check if a media blob exists in storage
   * 
   * @param storageKey - The storage key to check
   * @returns true if file exists, false otherwise
   */
  async exists(storageKey: string): Promise<boolean> {
    try {
      const sanitizedKey = path.basename(storageKey);
      const filePath = path.join(this.vaultPath, sanitizedKey);

      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get storage statistics (for monitoring)
   */
  async getStats(): Promise<{ fileCount: number; totalSize: number }> {
    try {
      const files = await fs.readdir(this.vaultPath);
      let totalSize = 0;
      let fileCount = 0;

      for (const file of files) {
        if (file.endsWith('.enc')) {
          const filePath = path.join(this.vaultPath, file);
          const stats = await fs.stat(filePath);
          totalSize += stats.size;
          fileCount++;
        }
      }

      return { fileCount, totalSize };
    } catch (err: any) {
      logger.error({ err: err.message }, 'Failed to get storage statistics');
      return { fileCount: 0, totalSize: 0 };
    }
  }

  /**
   * Cleanup orphaned files (files in storage but not in database)
   * This should be called periodically by a maintenance job
   */
  async cleanupOrphanedFiles(validStorageKeys: Set<string>): Promise<number> {
    try {
      const files = await fs.readdir(this.vaultPath);
      let deletedCount = 0;

      for (const file of files) {
        if (file.endsWith('.enc') && !validStorageKeys.has(file)) {
          const filePath = path.join(this.vaultPath, file);
          await fs.unlink(filePath);
          deletedCount++;
          logger.info({ file }, 'Orphaned media file cleaned up');
        }
      }

      if (deletedCount > 0) {
        logger.info({ deletedCount }, 'Orphaned file cleanup completed');
      }

      return deletedCount;
    } catch (err: any) {
      logger.error({ err: err.message }, 'Failed to cleanup orphaned files');
      return 0;
    }
  }
}

// Export singleton instance
export const storageService = new StorageService();